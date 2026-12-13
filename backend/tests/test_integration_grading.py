import os
import uuid

import pytest
from sqlalchemy import text

from app.core.db import SessionLocal
from app.models.marks import Mark
from app.models.mastery import Mastery
from app.models.rubric import Rubric
from app.models.submission import Submission
from app.models.topic import Topic
from app.models.user import User
from app.services.llm import llm_client


def _require_integration_db():
    """Skip unless a real, migrated database is explicitly provided.

    This test drives the Celery grading task against a live Postgres and
    therefore needs the schema from `alembic upgrade head`. It must not fail
    the default unit-test run when no database is available.
    """
    if os.getenv("RUN_INTEGRATION_TESTS") != "1":
        pytest.skip(
            "set RUN_INTEGRATION_TESTS=1 and DATABASE_URL to run DB integration tests"
        )
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:  # noqa: BLE001 - any connection failure means skip
        pytest.skip(f"integration database unavailable: {exc}")
    finally:
        db.close()


def test_grading_flow_integration(monkeypatch):
    _require_integration_db()

    async def fake_grade_with_vision(messages, model=None):
        return {
            "scores": [{"name": "Correct", "score": 1, "max": 1, "comment": "2+2=4"}],
            "total_score": 1,
            "max_score": 1,
            "feedback": "Correct",
        }

    # Keep the test deterministic and free of external LLM calls; the point is
    # the database/task flow (submission -> mark -> mastery), not the provider.
    monkeypatch.setattr(llm_client, "grade_with_vision", fake_grade_with_vision)

    db = SessionLocal()
    user = topic = rubric = submission = None
    try:
        user = User(clerk_id=f"test_{uuid.uuid4()}")
        db.add(user)
        db.commit()
        db.refresh(user)

        topic = Topic(name=f"Math-{uuid.uuid4()}", grade_level="K-12")
        db.add(topic)
        db.commit()
        db.refresh(topic)

        rubric = Rubric(
            topic_id=topic.id,
            title="Test",
            criteria=[
                {"name": "Correct", "max_points": 1, "description": "ok"}
            ],
        )
        db.add(rubric)
        db.commit()
        db.refresh(rubric)

        submission = Submission(
            user_id=user.id,
            topic_id=topic.id,
            content_text="2+2=4",
            image_keys=[],
            status="pending",
        )
        db.add(submission)
        db.commit()
        db.refresh(submission)

        from app.tasks.grading import grade_submission

        grade_submission(str(submission.id))

        db.expire_all()
        graded = (
            db.query(Submission).filter(Submission.id == submission.id).first()
        )
        assert graded is not None
        assert graded.status == "graded"

        mark = db.query(Mark).filter(Mark.submission_id == submission.id).first()
        assert mark is not None
        assert mark.total_score == 1.0
        assert mark.max_score == 1.0

        mastery = (
            db.query(Mastery)
            .filter(Mastery.user_id == user.id, Mastery.topic_id == topic.id)
            .first()
        )
        assert mastery is not None
        assert mastery.score == pytest.approx(1.0)
    finally:
        db.rollback()
        # Delete rows in foreign-key order so the test leaves no residue.
        if submission is not None:
            db.query(Mark).filter(Mark.submission_id == submission.id).delete()
        if user is not None:
            db.query(Mastery).filter(Mastery.user_id == user.id).delete()
        if submission is not None:
            db.query(Submission).filter(Submission.id == submission.id).delete()
        if rubric is not None:
            db.query(Rubric).filter(Rubric.id == rubric.id).delete()
        if topic is not None:
            db.query(Topic).filter(Topic.id == topic.id).delete()
        if user is not None:
            db.query(User).filter(User.id == user.id).delete()
        db.commit()
        db.close()
