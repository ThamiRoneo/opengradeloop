def test_presign_key_format():
    import uuid
    filename = "test.png"
    key = f"uploads/{uuid.uuid4()}-{filename}"
    assert key.startswith("uploads/")
    assert filename in key


def test_access_rejects_other_users_key(monkeypatch):
    from fastapi.testclient import TestClient
    from app.core.security import get_current_user
    from app.main import app
    from app.api.v1 import uploads as uploads_module

    class FakeStorage:
        is_configured = True

        def generate_presigned_get(self, key, expires=3600):
            return f"https://example.test/{key}"

    app.dependency_overrides[get_current_user] = lambda: {"sub": "demo-user"}
    monkeypatch.setattr(uploads_module, "storage_service", FakeStorage())
    try:
        response = TestClient(app).get(
            "/api/v1/uploads/access", params={"key": "uploads/other-user/work.png"}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 400
    assert "does not belong to this user" in response.text


def test_access_returns_presigned_url_for_owned_key(monkeypatch):
    from fastapi.testclient import TestClient
    from app.core.security import get_current_user
    from app.main import app
    from app.api.v1 import uploads as uploads_module

    class FakeStorage:
        is_configured = True

        def generate_presigned_get(self, key, expires=3600):
            return f"https://example.test/signed/{key}"

    app.dependency_overrides[get_current_user] = lambda: {"sub": "demo-user"}
    monkeypatch.setattr(uploads_module, "storage_service", FakeStorage())
    try:
        response = TestClient(app).get(
            "/api/v1/uploads/access", params={"key": "uploads/demo-user/work.png"}
        )
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["key"] == "uploads/demo-user/work.png"
    assert body["url"] == "https://example.test/signed/uploads/demo-user/work.png"
