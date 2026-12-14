import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.core.db import get_db
from app.core.security import get_current_user
from app.main import app
from app.models.assessment import Assessment, AssessmentItem
from app.models.mastery import Mastery
from app.models.topic import Topic
from app.models.user import User
from app.services.users import get_or_create_user


def _criterion_value(value):
    return getattr(value, "effective_value", getattr(value, "value", value))


def _matches_criterion(criterion, row) -> bool:
    left = getattr(criterion, "left", None)
    right = getattr(criterion, "right", None)
    if left is None or right is None:
        return True
    key = getattr(left, "key", None)
    if not key:
        return True
    actual = getattr(row, key, None)
    expected = _criterion_value(right)
    if isinstance(actual, uuid.UUID) and isinstance(expected, str):
        return str(actual) == expected
    return actual == expected


class FakeQuery:
    def __init__(self, rows):
        self.rows = list(rows)
        self.criteria = []
        self._offset = 0
        self._limit = None

    def _filtered(self):
        rows = self.rows
        for criterion in self.criteria:
            rows = [row for row in rows if _matches_criterion(criterion, row)]
        return rows

    def filter(self, *args, **kwargs):
        self.criteria.extend(args)
        return self

    def join(self, *args, **kwargs):
        return self

    def order_by(self, *args, **kwargs):
        return self

    def limit(self, value):
        self._limit = value
        return self

    def offset(self, value):
        self._offset = value
        return self

    def count(self):
        return len(self._filtered())

    def first(self):
        rows = self._filtered()
        return rows[0] if rows else None

    def all(self):
        rows = self._filtered()
        end = None if self._limit is None else self._offset + self._limit
        return rows[self._offset : end]


class FakeSession:
    def __init__(
        self,
        users=None,
        *,
        topics=None,
        mastery=None,
        assessments=None,
        items=None,
        fail_first_commit=False,
    ):
        self.users = list(users or [])
        self.topics = list(topics or [])
        self.mastery = list(mastery or [])
        self.assessments = list(assessments or [])
        self.items = list(items or [])
        self.fail_first_commit = fail_first_commit
        self.commits = 0
        self.rollbacks = 0

    def query(self, entity):
        if entity is User:
            rows = self.users
        elif entity is Topic:
            rows = self.topics
        elif entity is Mastery:
            rows = self.mastery
        elif entity is Assessment:
            rows = self.assessments
        elif entity is AssessmentItem:
            rows = self.items
        else:
            # AssessmentItem.question_text is used for the recently-asked
            # lookup; a fresh fake user has no recently asked questions.
            rows = []
        return FakeQuery(rows)

    def add(self, obj):
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        for rows, model in (
            (self.users, User),
            (self.topics, Topic),
            (self.mastery, Mastery),
            (self.assessments, Assessment),
            (self.items, AssessmentItem),
        ):
            if isinstance(obj, model) and obj not in rows:
                rows.append(obj)

    def flush(self):
        pass

    def commit(self):
        self.commits += 1
        if self.fail_first_commit and self.commits == 1:
            raise IntegrityError("INSERT INTO users", {}, Exception("duplicate clerk_id"))

    def rollback(self):
        self.rollbacks += 1

    def refresh(self, obj):
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()


def test_get_or_create_user_creates_missing_backend_user():
    db = FakeSession()

    user = get_or_create_user(db, {"sub": "clerk-new", "email": "new@example.com"})

    assert user.clerk_id == "clerk-new"
    assert user.email == "new@example.com"
    assert db.users == [user]


def test_get_or_create_user_returns_existing_user_without_creating_duplicate():
    existing = User(id=uuid.uuid4(), clerk_id="clerk-existing", email="old@example.com")
    db = FakeSession(users=[existing])

    user = get_or_create_user(db, {"sub": "clerk-existing", "email": "new@example.com"})

    assert user is existing
    assert db.users == [existing]
    assert db.commits == 0


def test_get_or_create_user_recovers_from_concurrent_insert():
    db = FakeSession(fail_first_commit=True)

    user = get_or_create_user(db, {"sub": "clerk-raced", "email": "race@example.com"})

    assert user.clerk_id == "clerk-raced"
    assert db.rollbacks == 1


def test_get_or_create_user_requires_clerk_subject():
    with pytest.raises(ValueError):
        get_or_create_user(FakeSession(), {"email": "missing-sub@example.com"})


def test_generate_assessment_provisions_first_time_user():
    db = FakeSession()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: {
        "sub": "clerk-first-practice",
        "email": "first.practice@example.com",
    }
    try:
        response = TestClient(app).post(
            "/api/v1/assessments/generate", json={"count": 5}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["assessment_id"]
    assert len(body["items"]) == 5
    assert len(db.users) == 1
    assert db.users[0].clerk_id == "clerk-first-practice"
    assert db.users[0].email == "first.practice@example.com"
    assert len(db.assessments) == 1
    assert len(db.items) == 5
    assert db.topics
    assert all(item.topic_id in {topic.id for topic in db.topics} for item in db.items)


def _assessment_item(assessment_id, topic_id, correct_answer):
    return AssessmentItem(
        id=uuid.uuid4(),
        assessment_id=assessment_id,
        topic_id=topic_id,
        question_text=f"Question for {correct_answer}",
        choices=[correct_answer, "wrong"],
        correct_answer=correct_answer,
        explanation="Because reasons.",
    )


def _client_for(db, clerk_id):
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_current_user] = lambda: {"sub": clerk_id}
    return TestClient(app)


def test_mixed_assessment_submit_creates_mastery_per_topic_once():
    user = User(id=uuid.uuid4(), clerk_id="clerk-mixed", email="mixed@example.com")
    fractions = Topic(id=uuid.uuid4(), name="fractions", grade_level="K-12")
    algebra = Topic(id=uuid.uuid4(), name="algebra", grade_level="K-12")
    assessment = Assessment(
        id=uuid.uuid4(), user_id=user.id, topic_id=None, difficulty=0.4, status="ready"
    )
    items = [
        _assessment_item(assessment.id, fractions.id, "1"),
        _assessment_item(assessment.id, fractions.id, "2"),
        _assessment_item(assessment.id, algebra.id, "3"),
    ]
    db = FakeSession(
        users=[user], topics=[fractions, algebra], assessments=[assessment], items=items
    )
    answers = {
        str(items[0].id): "1",
        str(items[1].id): "wrong",
        str(items[2].id): "3",
    }

    try:
        client = _client_for(db, "clerk-mixed")
        first = client.post(f"/api/v1/assessments/{assessment.id}/submit", json={"answers": answers})
        second = client.post(f"/api/v1/assessments/{assessment.id}/submit", json={"answers": answers})
    finally:
        app.dependency_overrides.clear()

    assert first.status_code == 200
    body = first.json()
    assert body["score"] == 2
    assert body["total"] == 3
    assert {update["topic_id"] for update in body["mastery_updates"]} == {
        str(fractions.id),
        str(algebra.id),
    }
    by_topic = {str(row.topic_id): row for row in db.mastery}
    assert by_topic[str(fractions.id)].score == 0.5
    assert by_topic[str(fractions.id)].attempts == 1
    assert by_topic[str(algebra.id)].score == 1.0
    assert by_topic[str(algebra.id)].attempts == 1

    assert second.status_code == 200
    assert second.json()["mastery_updates"] == []
    assert by_topic[str(fractions.id)].attempts == 1
    assert by_topic[str(algebra.id)].attempts == 1


def test_mixed_assessment_submit_updates_existing_mastery_with_ema():
    user = User(id=uuid.uuid4(), clerk_id="clerk-ema", email="ema@example.com")
    fractions = Topic(id=uuid.uuid4(), name="fractions", grade_level="K-12")
    existing = Mastery(
        id=uuid.uuid4(), user_id=user.id, topic_id=fractions.id, score=0.0, attempts=2
    )
    assessment = Assessment(
        id=uuid.uuid4(), user_id=user.id, topic_id=None, difficulty=0.4, status="ready"
    )
    item = _assessment_item(assessment.id, fractions.id, "1")
    db = FakeSession(
        users=[user],
        topics=[fractions],
        mastery=[existing],
        assessments=[assessment],
        items=[item],
    )

    try:
        response = _client_for(db, "clerk-ema").post(
            f"/api/v1/assessments/{assessment.id}/submit",
            json={"answers": {str(item.id): "1"}},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert existing.score == pytest.approx(0.3)
    assert existing.attempts == 3


def test_topic_specific_legacy_items_fall_back_to_assessment_topic():
    user = User(id=uuid.uuid4(), clerk_id="clerk-legacy", email="legacy@example.com")
    fractions = Topic(id=uuid.uuid4(), name="fractions", grade_level="K-12")
    assessment = Assessment(
        id=uuid.uuid4(),
        user_id=user.id,
        topic_id=fractions.id,
        difficulty=0.4,
        status="ready",
    )
    item = _assessment_item(assessment.id, None, "1")
    db = FakeSession(
        users=[user], topics=[fractions], assessments=[assessment], items=[item]
    )

    try:
        response = _client_for(db, "clerk-legacy").post(
            f"/api/v1/assessments/{assessment.id}/submit",
            json={"answers": {str(item.id): "1"}},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert len(db.mastery) == 1
    assert db.mastery[0].topic_id == fractions.id
    assert db.mastery[0].score == 1.0
    assert db.mastery[0].attempts == 1
