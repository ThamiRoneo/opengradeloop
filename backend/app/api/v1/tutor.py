import re
from typing import Optional

import json
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.security import get_current_user
from app.core.rate_limit import rate_limit
from app.services.context import build_curriculum_context
from app.services.llm import llm_client
from app.services.session import session_service
from app.models.user import User
from app.models.mastery import Mastery
from app.models.topic import Topic
from app.services.prereq_graph import readiness_for_topic

router = APIRouter()

SYSTEM_PROMPT = (
    "You are a patient Socratic math tutor for K-12 students. "
    "Never give the final answer first. Ask one guiding question at a time, "
    "build on the student's last response, and keep each turn under 120 words. "
    "If the student asks for the answer, guide them to derive it themselves. "
    "Use only age-appropriate language. If the request is off-topic or unsafe, "
    "politely steer back to math. "
    "Wrap every math expression in $...$ delimiters, or write it in plain "
    "readable form such as 3/4 x + 2; never emit bare LaTeX commands "
    "(for example \\frac or \\sqrt) outside $...$."
)


class ChatReq(BaseModel):
    model_config = ConfigDict()

    message: str = Field(min_length=1, max_length=4000)
    session_id: Optional[str] = Field(default=None, max_length=80)
    topic_id: Optional[str] = None


class HistoryMessage(BaseModel):
    role: str
    content: str


def _session_key(user_sub: str, session_id: Optional[str]) -> str:
    # Namespace by authenticated user so clients cannot spoof another
    # user's session by passing their id as session_id.
    sid = session_id or "default"
    if not re.fullmatch(r"[A-Za-z0-9_-]+", sid):
        sid = "default"
    return f"tutor:{user_sub}:{sid}"


def _clean_history(raw) -> list[dict[str, str]]:
    if not isinstance(raw, list):
        return []
    cleaned: list[dict[str, str]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        content = item.get("content")
        if role in {"user", "assistant"} and isinstance(content, str):
            cleaned.append({"role": role, "content": content})
    return cleaned[-10:]


def _student_context(db: Session, user_sub: str, topic_id: Optional[str], message: str) -> str:
    parts = []

    topic_name = None
    topic = None
    if topic_id:
        topic = db.query(Topic).filter(Topic.id == topic_id).first()
        topic_name = topic.name if topic else None

    curriculum = build_curriculum_context(db, query_text=message, topic_name=topic_name)
    if curriculum:
        parts.append(f"Curriculum context (use to guide, do not quote verbatim):\n{curriculum}")

    u = db.query(User).filter(User.clerk_id == user_sub).first()
    if u:
        if topic:
            m = (
                db.query(Mastery)
                .filter(Mastery.user_id == u.id, Mastery.topic_id == topic.id)
                .first()
            )
            if m and m.score is not None:
                parts.append(
                    f"The student's current mastery in {topic_name} is "
                    f"{round(m.score * 100)}%. Pitch hints accordingly."
                )
            readiness = readiness_for_topic(db, u.id, topic.id)
            if readiness.get("prerequisites"):
                mastered = [
                    p["name"] for p in readiness["prerequisites"] if p["mastered"]
                ]
                missing = readiness["missing_prerequisites"]
                if mastered:
                    parts.append(
                        f"Prerequisites already mastered for {topic_name}: "
                        f"{', '.join(mastered)}."
                    )
                if missing:
                    missing_text = ", ".join(
                        f"{p['name']} ({round((p['score'] or 0) * 100)}%)"
                        for p in missing
                    )
                    parts.append(
                        f"Prerequisites not yet mastered for {topic_name}: "
                        f"{missing_text}. Consider revisiting those foundations "
                        "before advancing."
                    )
        gaps = (
            db.query(Topic.name, Mastery.score)
            .join(Mastery, Mastery.topic_id == Topic.id)
            .filter(Mastery.user_id == u.id, Mastery.score < 0.6)
            .order_by(Mastery.score.asc())
            .limit(3)
            .all()
        )
        if gaps:
            gap_text = ", ".join(f"{name} ({round((score or 0) * 100)}%)" for name, score in gaps)
            parts.append(f"Current gap areas: {gap_text}.")

    return "\n\n".join(parts)


@router.get("/history", response_model=list[HistoryMessage])
def get_history(
    session_id: Optional[str] = Query(default=None, max_length=80),
    user=Depends(get_current_user),
):
    user_sub = str(user.get("sub") or "anon")
    key = _session_key(user_sub, session_id)
    return _clean_history(session_service.get(key))


@router.post("/chat")
@rate_limit(max_requests=30, window_seconds=60)
async def chat(req: ChatReq, request: Request, db: Session = Depends(get_db), user=Depends(get_current_user)):
    user_sub = str(user.get("sub") or "anon")
    key = _session_key(user_sub, req.session_id)
    history = _clean_history(session_service.get(key))
    history.append({"role": "user", "content": req.message})

    try:
        context = _student_context(db, user_sub, req.topic_id, req.message)
    except Exception:
        context = ""

    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    if context:
        messages.append({"role": "system", "content": context})
    messages += history[-10:]

    # Persist after context assembly, before streaming, so history is
    # not lost if the client disconnects mid-stream.
    session_service.set(key, history[-10:], ttl=3600)

    async def gen():
        assistant_text = ""
        try:
            async for token in llm_client.stream_chat(
                messages, model=settings.LLM_MODEL_TUTOR
            ):
                assistant_text += token
                yield f"data: {json.dumps({'token': token})}\n\n"
        except Exception:
            assistant_text = (
                "I cannot reach the tutor right now. Please try again in a moment. "
                "Meanwhile, what information do you already have from the problem?"
            )
            yield f"data: {json.dumps({'token': assistant_text})}\n\n"

        if assistant_text:
            session_service.set(
                key,
                (history + [{"role": "assistant", "content": assistant_text}])[-10:],
                ttl=3600,
            )
        yield "data: [DONE]\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream")
