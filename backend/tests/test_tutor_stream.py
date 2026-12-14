from fastapi.testclient import TestClient

from app.api.v1 import tutor as tutor_module
from app.core.db import get_db
from app.core.security import get_current_user
from app.main import app


class _StubSession:
    def query(self, *args, **kwargs):
        raise RuntimeError("no db in test")


def _client():
    app.dependency_overrides[get_current_user] = lambda: {"sub": "demo-user"}
    app.dependency_overrides[get_db] = lambda: _StubSession()
    return TestClient(app)


def test_tutor_streams_llm_tokens_and_saves_history(monkeypatch):
    stored = {}

    async def fake_stream(messages, model=None):
        assert messages[0]["role"] == "system"
        assert messages[-1] == {"role": "user", "content": "Help me solve 2x=10"}
        yield "Let's "
        yield "reason together."

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(
        tutor_module.session_service, "get", lambda key: stored.get(key)
    )
    monkeypatch.setattr(
        tutor_module.session_service,
        "set",
        lambda key, value, ttl=3600: stored.__setitem__(key, value),
    )

    try:
        response = _client().post(
            "/api/v1/tutor/chat", json={"message": "Help me solve 2x=10"}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert "Let's " in response.text
    assert "reason together." in response.text
    assert "[DONE]" in response.text
    history = stored["tutor:demo-user:default"]
    assert history[-1]["role"] == "assistant"
    assert history[-1]["content"] == "Let's reason together."


def test_tutor_stream_reports_llm_failure_honestly(monkeypatch):
    async def failing_stream(messages, model=None):
        raise RuntimeError("offline")
        yield  # pragma: no cover

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", failing_stream)
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: None)
    monkeypatch.setattr(
        tutor_module.session_service, "set", lambda key, value, ttl=3600: None
    )

    try:
        response = _client().post("/api/v1/tutor/chat", json={"message": "Hi"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert "cannot reach the tutor" in response.text


def test_tutor_history_returns_clean_messages_for_authenticated_user(monkeypatch):
    stored = {
        "tutor:demo-user:default": [
            {"role": "user", "content": "Help me solve 2x = 10"},
            {"role": "system", "content": "You are a tutor"},
            {"role": "assistant", "content": 123},
            "not a message",
            {"role": "assistant", "content": "What happens if you divide both sides by 2?"},
        ]
    }
    monkeypatch.setattr(
        tutor_module.session_service, "get", lambda key: stored.get(key)
    )

    try:
        response = _client().get("/api/v1/tutor/history")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == [
        {"role": "user", "content": "Help me solve 2x = 10"},
        {"role": "assistant", "content": "What happens if you divide both sides by 2?"},
    ]


def test_tutor_history_is_empty_without_a_saved_session(monkeypatch):
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: None)

    try:
        response = _client().get("/api/v1/tutor/history")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == []
