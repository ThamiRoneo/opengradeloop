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
        {"role": "user", "content": "Help me solve 2x = 10", "visual": None, "image_key": None},
        {
            "role": "assistant",
            "content": "What happens if you divide both sides by 2?",
            "visual": None,
            "image_key": None,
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


def test_tutor_chat_rejects_empty_message_and_no_image(monkeypatch):
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: [])
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value: None)
    monkeypatch.setattr(tutor_module, "build_curriculum_context", lambda *a, **k: "")

    try:
        response = _client().post(
            "/api/v1/tutor/chat", json={"message": "   ", "image_key": None}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 422


def test_tutor_chat_accepts_image_only_message_and_sends_image_part(monkeypatch):
    stored = {}
    captured = {}

    async def fake_stream(messages, model=None):
        captured["messages"] = messages
        yield "I can see your working. What did you do first?"

    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: stored.get(key))
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value, ttl=None: stored.__setitem__(key, value))
    monkeypatch.setattr(tutor_module, "build_curriculum_context", lambda *a, **k: "")
    monkeypatch.setattr(
        tutor_module.storage_service,
        "get_object_bytes",
        lambda key: (b"fakepngbytes", "image/png") if key == "uploads/demo-user/work.png" else None,
    )
    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "", "image_key": "uploads/demo-user/work.png"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert "I can see your working" in _sse_text(response.text)

    user_messages = [m for m in captured["messages"] if m["role"] == "user"]
    assert len(user_messages) == 1
    content = user_messages[0]["content"]
    assert isinstance(content, list)
    assert content[0]["type"] == "text"
    assert "uploaded a photo" in content[0]["text"]
    assert content[1]["type"] == "image_url"
    assert content[1]["image_url"]["url"].startswith("data:image/png;base64,")

    saved = stored["tutor:demo-user:default"]
    assert saved[-2]["role"] == "user"
    assert saved[-2]["image_key"] == "uploads/demo-user/work.png"
    assert saved[-2]["content"] == "(student uploaded a photo of their handwritten working)"


def test_tutor_chat_rejects_image_key_not_owned_by_user(monkeypatch):
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: [])
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value: None)
    monkeypatch.setattr(tutor_module, "build_curriculum_context", lambda *a, **k: "")

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "check this", "image_key": "uploads/other-user/work.png"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 400
    assert "does not belong to this user" in response.text


def test_tutor_chat_rejects_missing_image(monkeypatch):
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: [])
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value: None)
    monkeypatch.setattr(tutor_module, "build_curriculum_context", lambda *a, **k: "")
    monkeypatch.setattr(tutor_module.storage_service, "get_object_bytes", lambda key: None)

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "check this", "image_key": "uploads/demo-user/missing.png"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 400
    assert "could not be loaded" in response.text.lower()


def test_tutor_chat_rejects_oversized_image(monkeypatch):
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: [])
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value: None)
    monkeypatch.setattr(tutor_module, "build_curriculum_context", lambda *a, **k: "")
    monkeypatch.setattr(
        tutor_module.storage_service,
        "get_object_bytes",
        lambda key: (b"x" * (10 * 1024 * 1024 + 1), "image/png"),
    )

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "check this", "image_key": "uploads/demo-user/big.png"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 400
    assert "too large" in response.text.lower()


def test_tutor_history_includes_image_key_for_owned_image(monkeypatch):
    stored = {
        "tutor:demo-user:default": [
            {"role": "user", "content": "see my work", "image_key": "uploads/demo-user/work.png"},
            {"role": "assistant", "content": "Nice start."},
        ]
    }
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: stored.get(key))

    try:
        response = _client().get("/api/v1/tutor/history")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json()[0]["image_key"] == "uploads/demo-user/work.png"


def test_tutor_chat_falls_back_to_photo_transcript_when_stream_rejects_images(monkeypatch):
    stored = {}
    captured = {"streams": []}

    async def fake_stream(messages, model=None):
        captured["streams"].append(messages)
        if len(captured["streams"]) == 1:
            raise RuntimeError("LLM stream failed: 400 Unsupported image_url part")
        yield "I can see your work. What did you do after the first line?"

    async def fake_chat_json(messages, model=None, temperature=0.2):
        return {"description": "Problem: solve 2x = 10. Student wrote 2x = 10, x = 5."}

    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: stored.get(key))
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value, ttl=None: stored.__setitem__(key, value))
    monkeypatch.setattr(tutor_module, "build_curriculum_context", lambda *a, **k: "")
    monkeypatch.setattr(
        tutor_module.storage_service,
        "get_object_bytes",
        lambda key: (b"fakepngbytes", "image/png"),
    )
    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.llm_client, "chat_json", fake_chat_json)

    try:
        response = _client().post(
            "/api/v1/tutor/chat",
            json={"message": "check my work", "image_key": "uploads/demo-user/work.png"},
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert "I can see your work" in _sse_text(response.text)
    assert len(captured["streams"]) == 2

    first_user = [m for m in captured["streams"][0] if m["role"] == "user"][-1]
    assert isinstance(first_user["content"], list)
    assert any(part.get("type") == "image_url" for part in first_user["content"])

    second_user = [m for m in captured["streams"][1] if m["role"] == "user"][-1]
    assert isinstance(second_user["content"], str)
    assert "Student photo transcript: Problem: solve 2x = 10" in second_user["content"]


def test_system_prompt_requires_socratic_first_turn_and_no_duplicate_math():
    prompt = tutor_module.SYSTEM_PROMPT
    assert "do not give a full worked solution" in prompt.lower()
    assert "one guiding question" in prompt.lower()
    assert "write each math expression only once" in prompt.lower()
    assert "never write the same expression twice" in prompt.lower()


def test_initial_solve_request_buffers_and_rewrites_full_solution(monkeypatch):
    stored = {}

    async def fake_stream(messages, model=None):
        assert "Socratic math tutor" in messages[0]["content"]
        yield "To solve the equation 3x + 5 = 20, subtract 5 from both sides.\n"
        yield "3x = 15\n"
        yield "Divide both sides by 3.\n"
        yield "x = 5\n"
        yield "Check your work: 3(5)+5=20."

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: stored.get(key))
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value, ttl=3600: stored.__setitem__(key, value))

    try:
        response = _client().post("/api/v1/tutor/chat", json={"message": "Help me solve 3x + 5 = 20"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    text = _sse_text(response.text)
    assert "x = 5" not in text.lower().replace("x=5", "x = 5")
    assert "subtract 5 from both sides" not in text.lower()
    assert "check your work" not in text.lower()
    assert "?" in text
    assert "3x + 5 = 20" in text or "solve" in text.lower()
    saved = stored["tutor:demo-user:default"][-1]["content"]
    assert "x = 5" not in saved.lower().replace("x=5", "x = 5")
    assert "?" in saved


def test_explicit_answer_request_is_not_rewritten(monkeypatch):
    stored = {}

    async def fake_stream(messages, model=None):
        yield "Step 1: subtract 5. Step 2: divide by 3. x = 5. Check your work: 20 = 20."

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: stored.get(key))
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value, ttl=3600: stored.__setitem__(key, value))

    try:
        response = _client().post("/api/v1/tutor/chat", json={"message": "Give me the answer to 3x + 5 = 20"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    text = _sse_text(response.text)
    assert "x = 5" in text


def test_follow_up_after_student_work_is_not_rewritten(monkeypatch):
    stored = {
        "tutor:demo-user:default": [
            {"role": "user", "content": "Help me solve 3x + 5 = 20"},
            {"role": "assistant", "content": "What would you try first to get x by itself?"},
        ]
    }

    async def fake_stream(messages, model=None):
        yield "Good start. After subtracting 5 you get 3x = 15. What should you do next?"

    monkeypatch.setattr(tutor_module.llm_client, "stream_chat", fake_stream)
    monkeypatch.setattr(tutor_module.session_service, "get", lambda key: stored.get(key))
    monkeypatch.setattr(tutor_module.session_service, "set", lambda key, value, ttl=3600: stored.__setitem__(key, value))

    try:
        response = _client().post("/api/v1/tutor/chat", json={"message": "Subtract 5 from both sides"})
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    text = _sse_text(response.text)
    assert "3x = 15" in text
    assert "What should you do next?" in text
