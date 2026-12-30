# RPSIT CONNECT — Deployment Runbook

## 1. Pre-Deploy
1. Confirm GitHub Actions CI (`backend` and `frontend` jobs) is green on the target commit.
2. Take a pre-deployment database + private storage backup using `infra/backups/backup_postgres.sh`.

## 2. Deploy
1. Build and push or build locally: `docker compose -f infra/docker/docker-compose.yml build`.
2. Run database migrations: `docker compose -f infra/docker/docker-compose.yml run --rm backend python -m alembic upgrade head`.
3. Roll updated containers: `docker compose -f infra/docker/docker-compose.yml up -d`.
4. Verify `GET /health/live` and `GET /health/ready`.

## 3. Rollback
1. Re-deploy the previous container tag (`docker compose up -d`).
2. If the release included a schema migration, restore the pre-deployment PostgreSQL backup or run `python -m alembic downgrade <previous_revision>` after verifying data safety.
