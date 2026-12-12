FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends build-essential libpq-dev && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN chmod +x /app/docker-entrypoint.sh

EXPOSE 8000

# Demo deployment runs the Celery worker in the same container as the web
# service to avoid a second always-on Render service. Local Compose overrides
# this command and keeps its dedicated celery_worker container.
#
# Render free web services skip preDeployCommand, so the entrypoint runs
# Alembic before Gunicorn starts. Set RUN_ALEMBIC_MIGRATIONS=false to opt out.
ENTRYPOINT ["/app/docker-entrypoint.sh"]
