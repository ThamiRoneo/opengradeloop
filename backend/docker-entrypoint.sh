#!/bin/sh
set -eu

# Render free web services cannot run preDeployCommand. Apply migrations
# before process startup instead. Alembic is transactional and idempotent;
# each boot retries only unapplied revisions.
if [ "${RUN_ALEMBIC_MIGRATIONS:-true}" = "true" ]; then
  alembic upgrade head
fi

# Explicit service commands (Compose migrate/celery) override the default
# web process and must be executed directly instead of also starting gunicorn.
if [ "$#" -gt 0 ]; then
  exec "$@"
fi

if [ "${EMBED_CELERY_WORKER:-true}" != "false" ]; then
  celery -A app.tasks worker --loglevel=info --concurrency=1 &
fi

exec gunicorn app.main:app \
  -k uvicorn.workers.UvicornWorker \
  -w "${WEB_CONCURRENCY:-1}" \
  -b "0.0.0.0:${PORT:-8000}" \
  --timeout 60 \
  --graceful-timeout 30
