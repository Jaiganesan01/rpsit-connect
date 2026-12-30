# RPSIT CONNECT — Production Deployment Guide

## 1. Deployment Architecture
- **Frontend:** Vite-built React + TypeScript + PWA (`frontend/dist`) served by unprivileged Nginx (`infra/docker/Dockerfile.frontend`, `infra/nginx/rpsit-connect.conf`) behind a TLS-terminating load balancer/reverse proxy.
- **Backend:** FastAPI + Uvicorn (`infra/docker/Dockerfile.backend`), non-root `rpsit` user, `/health/live` and `/health/ready` probes.
- **Database:** Managed or containerized PostgreSQL 16+ (`52` normalized tables across Alembic revisions `0001`–`0008`).
- **Private Storage:** Persistent private volume (`STORAGE_LOCAL_ROOT`) or S3-compatible bucket (`STORAGE_PROVIDER=s3`).

## 2. Pre-Deployment Checklist
1. Copy `.env.example` to `.env` (or load into your hosting secret manager) and set `APP_ENV=production`, `APP_DEBUG=false`, `COOKIE_SECURE=true`, strong `JWT_SECRET_KEY` and `STORAGE_SIGNING_SECRET`, `ALLOWED_ORIGINS`, and `TRUSTED_HOSTS`.
2. Build and start services:
   ```bash
   docker compose -f infra/docker/docker-compose.yml up -d --build
   ```
3. Apply migrations and baseline seed:
   ```bash
   docker compose -f infra/docker/docker-compose.yml exec backend python -m alembic upgrade head
   docker compose -f infra/docker/docker-compose.yml exec backend python -m app.cli seed
   docker compose -f infra/docker/docker-compose.yml exec backend python -m app.cli create-principal
   ```
4. Verify `/health/ready` returns `200` with `"status": "ready"`.
