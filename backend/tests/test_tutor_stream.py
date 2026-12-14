import json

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


def _sse_events(text):
    events = []
    for line in text.splitlines():
        if line.startswith("data: ") and line[6:] != "[DONE]":
            events.append(json.loads(line[6:]))
    return events


def _sse_text(text):
    return "".join(event["token"] for event in _sse_events(text) if "token" in event)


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
    assert _sse_text(response.text) == "Let's reason together."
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
        {"role": "user", "content": "Help me solve 2x = 10", "visual": None},
        {
            "role": "assistant",
            "content": "What happens if you divide both sides by 2?",
            "visual": None,
        },
    ]


def test_tutor_history_is_empty_without_a_saved_session(monkeypatch):
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: None)

    try:
        response = _client().get("/api/v1/tutor/history")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == []


def test_tutor_visual_block_is_extracted_validated_and_persisted(monkeypatch):
    stored = {}

    async def fake_stream(messages, model=None):
        yield "Look at this bar. "
        yield "```vis"
        yield 'ual\n{"type": "fraction", "numerator": 3, "denominator": 4}\n```'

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
        client = _client()
        response = client.post(
            "/api/v1/tutor/chat", json={"message": "Show me three quarters"}
        )
        history_response = client.get("/api/v1/tutor/history")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert _sse_text(response.text) == "Look at this bar. "
    assert "```visual" not in response.text
    visuals = [event["visual"] for event in _sse_events(response.text) if "visual" in event]
    assert len(visuals) == 1
    assert visuals[0]["type"] == "fraction"

    saved = stored["tutor:demo-user:default"][-1]
    assert saved["role"] == "assistant"
    assert saved["content"] == "Look at this bar."
    assert saved["visual"]["type"] == "fraction"
    assert saved["visual"]["numerator"] == 3
    assert saved["visual"]["denominator"] == 4

    assert history_response.status_code == 200
    last = history_response.json()[-1]
    assert last["visual"]["type"] == "fraction"
    assert last["visual"]["numerator"] == 3


def test_tutor_invalid_visual_block_is_dropped_and_text_kept(monkeypatch):
    stored = {}

    async def fake_stream(messages, model=None):
        yield "Text first. "
        yield '```visual\n{"type": "fraction", "numerator": 9, "denominator": 4}\n```'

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
        response = _client().post("/api/v1/tutor/chat", json={"message": "Show me 9/4"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert _sse_text(response.text).strip() == "Text first."
    assert '"visual"' not in response.text
    saved = stored["tutor:demo-user:default"][-1]
    assert saved == {"role": "assistant", "content": "Text first."}


def test_system_prompt_forbids_ascii_drawings_and_requires_visual_blocks():
    prompt = tutor_module.SYSTEM_PROMPT
    assert "ASCII" in prompt
    assert "only code fence allowed" in prompt
    assert "MUST include the matching visual block" in prompt


def _stub_session_service(monkeypatch, stored):
    monkeypatch.setattr(
        tutor_module.session_service, "get", lambda key: stored.get(key)
    )
    monkeypatch.setattr(
        tutor_module.session_service,
        "set",
        lambda key, value, ttl=3600: stored.__setitem__(key, value),
    )


def test_second_pass_visual_replaces_ascii_bar_when_student_asks_to_be_shown(monkeypatch):
    stored = {}
    chat_json_calls = []

    async def fake_stream(messages, model=None):
        yield "Here you go:\n"
        yield "```text\n+---+---+\n| X |   |\n+---+---+\n```\n"
        yield "What fraction is shaded?"

    async def fake_chat_json(messages, model=None, temperature=0.2):
        chat_json_calls.append(messages)
        return {"type": "fraction", "numerator": 1, "denominator": 4}

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.llm_client, "chat_json", fake_chat_json)
    _stub_session_service(monkeypatch, stored)

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "Please show me 3/4 as a fraction bar, then ask me what part is shaded."},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    streamed_text = _sse_text(response.text)
    assert "+---" not in streamed_text
    assert "```" not in streamed_text
    assert "Here you go:" in streamed_text
    assert "What fraction is shaded?" in streamed_text
    assert len(chat_json_calls) == 1

    visuals = [event["visual"] for event in _sse_events(response.text) if "visual" in event]
    assert len(visuals) == 1
    assert visuals[0]["type"] == "fraction"

    saved = stored["tutor:demo-user:default"][-1]
    assert "+---" not in saved["content"]
    assert saved["visual"]["type"] == "fraction"


def test_second_pass_none_still_strips_ascii_fence_without_visual(monkeypatch):
    stored = {}

    async def fake_stream(messages, model=None):
        yield "Here you go:\n"
        yield "```text\n+---+---+\n| X |   |\n+---+---+\n```\n"
        yield "What fraction is shaded?"

    async def fake_chat_json(messages, model=None, temperature=0.2):
        return {"type": "none"}

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.llm_client, "chat_json", fake_chat_json)
    _stub_session_service(monkeypatch, stored)

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "Please show me 3/4 as a fraction bar"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert "+---" not in _sse_text(response.text)
    assert '"visual"' not in response.text
    saved = stored["tutor:demo-user:default"][-1]
    assert saved["content"] == "Here you go:\n\nWhat fraction is shaded?"
    assert "visual" not in saved


def test_no_second_pass_without_visual_request(monkeypatch):
    stored = {}
    calls = []

    async def fake_stream(messages, model=None):
        yield "Fractions are equal parts of a whole. "
        yield "How many equal parts can you see in a pizza shared by four friends?"

    async def fake_chat_json(messages, model=None, temperature=0.2):
        calls.append(messages)
        return {"type": "fraction", "numerator": 1, "denominator": 4}

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.llm_client, "chat_json", fake_chat_json)
    _stub_session_service(monkeypatch, stored)

    try:
        response = _client().post(
            "/api/v1/tutor/chat", json={"message": "Explain fractions simply"}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert calls == []
    assert '"visual"' not in response.text
