# OpenGradeLoop

AI-powered math tutoring for K-12 students. Submit work for rubric-grounded grading, track per-topic mastery with gap reports, take adaptive practice assessments, and learn with a Socratic tutor.

**Live demo:** https://frontend-rose-seven-61.vercel.app

> Demo snapshot/GIF: add a 30–60s walkthrough GIF at `docs/demo.gif` and embed it here for quick recruiter scanning.
> <!-- ![OpenGradeLoop demo](docs/demo.gif) -->

## My role / What I built

Solo full-stack/AI build (end-to-end):
- Built the Next.js/TypeScript frontend (Clerk auth, student flows for submissions, mastery, practice, and tutoring).
- Built the FastAPI backend with SQLAlchemy/Alembic models and REST APIs for grading, mastery tracking, gap reports, and adaptive practice.
- Integrated Gemini-powered LLM workflows for Socratic tutoring and rubric/vision-based submission grading.
- Implemented Postgres + pgvector retrieval foundations and async processing with Celery/Redis.
- Containerized the stack with Docker and documented local/production setup.

## Features

- **Submission grading** — Text and image uploads graded against curriculum rubrics with LLM vision
- **Mastery tracking** — Per-topic EMA mastery scores that update after each graded submission
- **Gap reports** — Focus areas surfaced automatically based on mastery thresholds
- **Adaptive practice** — Assessments tailored to the student's current mastery level
- **Socratic tutor** — Conversational tutoring that guides through problems without giving answers away
- **Curriculum-aligned** — Knowledge graph drives grading, assessments, and tutoring

## Tech Stack

- **Frontend**: Next.js 16, TypeScript, Tailwind CSS v4, Clerk auth
- **Backend**: FastAPI, SQLAlchemy, Alembic, Postgres with pgvector
- **Workers**: Celery, Redis
- **AI/ML**: Gemini free tier for grading and tutoring (OpenAI-compatible endpoint), pgvector for retrieval

## Quick start (local)

### Backend (FastAPI)
```bash
cd backend
cp ../infra/.env.example .env  # edit with keys
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

### Worker (Celery)
```bash
cd backend
celery -A app.tasks worker --loglevel=info
```

### Frontend (Next.js)
```bash
cd frontend
corepack enable
pnpm install --frozen-lockfile
pnpm dev  # http://localhost:3000
```

Create `frontend/.env.local` if you need to override the API or Clerk settings; see `frontend/README.md`.

### Docker (full stack)
```bash
cd infra
docker compose up --build
```

## Environment variables

No secrets are committed. Copy relevant names from `infra/.env.example` (local) or `infra/.env.prod.example` (production); frontend-only settings are not in those backend templates.

### Frontend

Create `frontend/.env.local`:

```bash
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=<clerk-publishable-key>
CLERK_SECRET_KEY=<clerk-secret-key>
```

- `NEXT_PUBLIC_API_URL` defaults to `http://localhost:8000/api/v1`; it and other `NEXT_PUBLIC_*` values are baked in at build time.
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is the frontend Clerk key name. `CLERK_PUBLISHABLE_KEY` is the backend name for the Clerk publishable key.
- `CLERK_SECRET_KEY` is server-only. Set `NEXT_PUBLIC_*` values before `pnpm build`, especially when building a production container.

### Backend

Full local stack reads `infra/.env`. Relevant names include `DATABASE_URL`, `REDIS_URL`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_JWKS_URL`, `CLERK_ISSUER`, `CLERK_AUDIENCE`, `OPENAI_API_KEY`, and `CORS_ORIGINS`. Production secrets are platform/deployment environment variables; never commit `.env` or `.env.prod`.

### Clerk key mapping

Use the same Clerk application keys in the appropriate server-side env stores: `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` for `@clerk/nextjs`, `CLERK_PUBLISHABLE_KEY` for backend code that reads it, `CLERK_SECRET_KEY` for server auth, and `CLERK_JWKS_URL` for backend JWT verification. `CLERK_ISSUER` and `CLERK_AUDIENCE` are optional backend JWT checks unless enforcement is required.

