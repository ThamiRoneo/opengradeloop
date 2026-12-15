# Deploy Checklist

Last audited 2026-12-15 against the live Render + Vercel deployment.

## Pre-deploy
- [ ] Rotate all secrets (Clerk, OpenAI, S3) - old keys in infra/.env.bak
  - Not done: the Clerk dev secret key shared in chat on 2026-12-13 is still the live key in Vercel + Render; rotate it in both. OpenAI/S3 rotation unverified. (infra/.env.bak itself is not present locally.)
- [x] Create infra/.env.prod from infra/.env.prod.example with real values
  - Superseded: production config lives in Render + Vercel env vars (all expected keys present on the Render service). `infra/.env.prod` is only needed for the local Compose path and does not exist.
- [x] Set CORS_ORIGINS to production frontend URL
  - Verified live 2026-12-15: CORS preflight from https://frontend-rose-seven-61.vercel.app is allowed.
- [x] Configure TRUSTED_PROXIES for LB/proxy
  - Set in `render.yaml`, but currently `"*"` (trusts proxied headers from anywhere). Tighten to Render's proxy ranges when convenient.
- [x] Use managed Postgres (pgvector) + managed Redis with TLS/auth
  - Managed Render Postgres + Redis in use; `/readyz` green and the pgvector migration is applied. Connection TLS/auth not independently verifiable (env values are not exposed by the API); services talk over Render's private network.
- [ ] Set DATABASE_URL with sslmode=require
  - Unverified: the value is not exposed by the Render API. Likely unnecessary on Render's private-network Postgres connection; confirm in the dashboard if external access is ever enabled.
- [x] Enable RATE_LIMIT_FAIL_CLOSED=true in prod
  - Set in `render.yaml` and present on the Render service.

## Build/Deploy
- [x] Run migrations: `alembic upgrade head` (or migrate service)
  - Head `0004` applied in production 2026-12-14 (Render pre-deploy/entrypoint).
- [x] Deploy backend (gunicorn) with health checks
  - Live on Render; `healthCheckPath: /readyz` in `render.yaml`.
- [x] Confirm Celery processing (separate worker, or embedded worker in web; Render uses embedded by default)
  - Embedded worker enabled by default in `backend/docker-entrypoint.sh` (`EMBED_CELERY_WORKER` unset); no separate worker service in `render.yaml`.
- [x] Deploy frontend to Vercel or container (standalone)
  - Live on Vercel (`output: "standalone"`), verified end-to-end 2026-12-14/15.
- [x] Configure TLS (Caddy/platform LB)
  - Platform certificates on Vercel + Render (HTTPS everywhere). Caddy only applies to the local Compose path.
- [x] Set up reverse proxy to backend
  - N/A in current topology: the frontend calls the backend cross-origin directly (`NEXT_PUBLIC_API_URL`) with CORS; there is no reverse proxy to configure.

## Post-deploy
- [x] Verify /health, /livez, /readyz
  - All returned 200 on 2026-12-15.
- [x] Verify /metrics accessible (if scraped)
  - Returns 200. Note it is publicly accessible — restrict or accept the exposure deliberately.
- [ ] Test auth, rate limiting, file uploads
  - Partial: auth flows verified extensively in production (sign-in redirect, protected routes, Practice, Tutor, Mastery). Rate limiting is implemented and fail-closed is configured but not load-tested. Photo uploads / S3 storage not yet exercised end-to-end in production.
- [ ] Monitor logs/metrics/errors
  - Render logs/metrics exist; no external uptime monitoring or alerting verified.
- [ ] Configure backups/PITR for DB
  - Unknown — depends on the Postgres plan in the Render dashboard; verify there.
