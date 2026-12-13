import random

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from pydantic import BaseModel, ConfigDict, Field
from typing import Optional

from app.core.db import get_db
from app.core.security import get_current_user
from app.core.errors import NotFoundError
from app.models.topic import Topic
from app.models.assessment import Assessment, AssessmentItem
from app.models.mastery import Mastery
from app.schemas.pagination import PaginationParams, PaginatedResponse
from app.services.question_bank import MATH_QUESTIONS
from app.services.prereq_graph import readiness_for_topic
from app.services.users import get_or_create_user

router = APIRouter()


class GenReq(BaseModel):
    model_config = ConfigDict()

    topic_id: Optional[str] = None
    count: int = Field(default=5, ge=1, le=10)


class SubmitReq(BaseModel):
    model_config = ConfigDict()

    answers: dict[str, str] = {}


def _recently_asked(db: Session, user_id, topic_id) -> set[str]:
    recent = (
        db.query(AssessmentItem.question_text)
        .join(Assessment, Assessment.id == AssessmentItem.assessment_id)
        .filter(Assessment.user_id == user_id)
        .order_by(Assessment.created_at.desc())
        .limit(25)
        .all()
    )
    return {row[0] for row in recent}


@router.post("/generate")
def generate(req: GenReq, db: Session = Depends(get_db), user=Depends(get_current_user)):
    u = get_or_create_user(db, user)

    topic = None
    if req.topic_id:
        topic = db.query(Topic).filter(Topic.id == req.topic_id).first()
        if not topic:
            raise NotFoundError("Topic not found")

    # Adaptive target: practice near the student's current mastery
    # (low mastery -> easier questions, high mastery -> harder).
    difficulty = 0.4
    if topic:
        m = db.query(Mastery).filter(Mastery.user_id == u.id, Mastery.topic_id == topic.id).first()
        if m and m.score is not None:
            difficulty = max(0.2, min(0.9, m.score))

    if topic:
        pool = [q for q in MATH_QUESTIONS if q["topic"].lower() == topic.name.lower()]
        if not pool:
            raise NotFoundError("No practice questions available for this topic yet")
    else:
        pool = list(MATH_QUESTIONS)

    ranked = sorted(pool, key=lambda q: abs(q["difficulty"] - difficulty))

    asked_recently = _recently_asked(db, u.id, topic.id if topic else None)
    fresh = [q for q in ranked if q["question"] not in asked_recently]
    candidates = fresh if len(fresh) >= req.count else ranked

    # Shuffle within a window around the target difficulty for variety,
    # never repeating a question inside one assessment.
    window = candidates[: max(req.count * 2, req.count)]
    random.SystemRandom().shuffle(window)
    selected = window[: req.count]

    a = Assessment(user_id=u.id, topic_id=topic.id if topic else req.topic_id, difficulty=difficulty, status="ready")
    db.add(a)
    db.commit()
    db.refresh(a)

    for q in selected:
        item = AssessmentItem(
            assessment_id=a.id,
            question_text=q["question"],
            choices=q["choices"],
            correct_answer=q["answer"],
            explanation=q.get("explanation") or f"Review {q['topic']} fundamentals.",
        )
        db.add(item)
    db.commit()

    items = db.query(AssessmentItem).filter(AssessmentItem.assessment_id == a.id).all()
    readiness = (
        readiness_for_topic(db, u.id, topic.id)
        if topic
        else {"prerequisites": [], "missing_prerequisites": [], "ready": True}
    )
    return {
        "assessment_id": str(a.id),
        "difficulty": difficulty,
        "topic_id": str(topic.id) if topic else None,
        "prerequisites": readiness["prerequisites"],
        "missing_prerequisites": readiness["missing_prerequisites"],
        "ready": readiness["ready"],
        "items": [
            {"id": str(it.id), "question_text": it.question_text, "choices": it.choices}
            for it in items
        ],
    }


@router.get("/bank")
def get_bank(page: PaginationParams = Depends(), db: Session = Depends(get_db), user=Depends(get_current_user)):
    # Authenticated, and answers are never exposed here.
    total = len(MATH_QUESTIONS)
    items = [
        {
            "topic": q["topic"],
            "question": q["question"],
            "choices": q["choices"],
            "difficulty": q["difficulty"],
        }
        for q in MATH_QUESTIONS[page.offset:page.offset + page.limit]
    ]
    return {"items": items, "total": total, "limit": page.limit, "offset": page.offset}


@router.get("/assessments")
def list_assessments(page: PaginationParams = Depends(), db: Session = Depends(get_db), user=Depends(get_current_user)):
    u = get_or_create_user(db, user)
    q = db.query(Assessment).filter(Assessment.user_id == u.id).order_by(Assessment.created_at.desc())
    total = q.count()
    items = q.offset(page.offset).limit(page.limit).all()
    return {"items": [{"id": str(a.id), "topic_id": a.topic_id, "difficulty": a.difficulty, "status": a.status} for a in items], "total": total, "limit": page.limit, "offset": page.offset}


@router.post("/{assessment_id}/submit")
def submit_assessment(
    assessment_id: str,
    req: SubmitReq,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    u = get_or_create_user(db, user)

    assessment = (
        db.query(Assessment)
        .filter(Assessment.id == assessment_id, Assessment.user_id == u.id)
        .first()
    )
    if not assessment:
        raise NotFoundError("Assessment not found")

    already_completed = assessment.status == "completed"

    items = db.query(AssessmentItem).filter(AssessmentItem.assessment_id == assessment_id).all()
    total = len(items)
    score = 0
    results = []
    for it in items:
        answer = req.answers.get(str(it.id))
        correct = bool(it.correct_answer) and (answer or "").strip() == it.correct_answer.strip()
        if correct:
            score += 1
        results.append(
            {
                "item_id": str(it.id),
                "correct": correct,
                "correct_answer": it.correct_answer,
                "explanation": it.explanation,
            }
        )

    percentage = (score / total) if total else 0.0
    # Idempotent: only the first submit updates mastery.
    if not already_completed and items and assessment.topic_id:
        m = db.query(Mastery).filter(
            Mastery.user_id == u.id, Mastery.topic_id == assessment.topic_id
        ).first()
        if not m:
            m = Mastery(user_id=u.id, topic_id=assessment.topic_id, score=percentage, attempts=1)
            db.add(m)
        else:
            alpha = 0.3
            m.score = max(0.0, min(1.0, alpha * percentage + (1 - alpha) * (m.score or 0)))
            m.attempts = (m.attempts or 0) + 1

    assessment.status = "completed"
    db.commit()
    return {
        "score": score,
        "total": total,
        "percentage": percentage,
        "results": results,
    }
