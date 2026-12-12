from pathlib import Path

from app.api.v1 import submissions
from app.tasks import celery_app, grade_submission


def test_celery_registers_grading_task():
    assert "app.tasks.grading" in celery_app.conf.include
    assert any(name.endswith("grade_submission") for name in celery_app.tasks)


def test_submission_redis_client_uses_configured_url(monkeypatch):
    captured = {}

    class FakeRedis:
        pass

    def fake_from_url(url, **kwargs):
        captured["url"] = url
        return FakeRedis()

    monkeypatch.setattr(submissions.Redis, "from_url", fake_from_url)
    monkeypatch.setattr(
        submissions.settings,
        "REDIS_URL",
        "redis://example.test:6380/2",
        raising=False,
    )

    assert isinstance(submissions.get_redis_client(), FakeRedis)
    assert captured["url"] == "redis://example.test:6380/2"


def test_docker_image_starts_celery_and_web_server():
    backend_dir = Path(__file__).resolve().parents[1]
    dockerfile = (backend_dir / "Dockerfile").read_text()
    entrypoint = (backend_dir / "docker-entrypoint.sh").read_text()

    # Process startup lives in the entrypoint, which the image uses as ENTRYPOINT.
    assert "ENTRYPOINT" in dockerfile and "docker-entrypoint.sh" in dockerfile
    assert "celery -A app.tasks worker --loglevel=info --concurrency=1 &" in entrypoint
    assert "exec gunicorn app.main:app" in entrypoint


def test_docker_entrypoint_runs_migrations_before_startup():
    entrypoint = (
        Path(__file__).resolve().parents[1] / "docker-entrypoint.sh"
    ).read_text()

    # Render free services skip preDeployCommand, so migrations run at boot.
    assert 'RUN_ALEMBIC_MIGRATIONS:-true' in entrypoint
    assert "alembic upgrade head" in entrypoint


def test_render_blueprint_has_no_separate_paid_worker():
    blueprint = (
        Path(__file__).resolve().parents[2] / "render.yaml"
    ).read_text()

    assert "- type: worker" not in blueprint
