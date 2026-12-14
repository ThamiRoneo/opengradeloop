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


class FakeQuery:
    def __init__(self, rows):
        self.rows = list(rows)
        self._offset = 0
        self._limit = None

    def filter(self, *args, **kwargs):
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
        return len(self.rows)

    def first(self):
        return self.rows[0] if self.rows else None

    def all(self):
        end = None if self._limit is None else self._offset + self._limit
        return self.rows[self._offset : end]


class FakeSession:
    def __init__(self, users=None, *, fail_first_commit=False):
        self.users = list(users or [])
        self.topics = []
        self.mastery = []
        self.assessments = []
        self.items = []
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
