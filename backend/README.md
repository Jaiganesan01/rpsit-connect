# RPSIT CONNECT — Backend API Service

> **Status:** Core FastAPI backend, SQLAlchemy 2.x ORM (25 tables), Alembic initial schema migration, RBAC, private local attachment storage, and pytest verification implemented in Prompt 10.  
> **AI Engine & Live Email/S3 Connectors:** Pluggable AI draft endpoints (`/api/v1/ai/draft/*`), TOTP/MFA enrollment (`/api/v1/auth/mfa/verify`), and production S3/SMTP providers remain configurable integration targets for upcoming prompts.

---

## Implemented Stack

- **Runtime:** Python 3.12+
- **Web Framework:** FastAPI + Starlette + Pydantic v2 (`email-validator`)
- **ORM & Migrations:** SQLAlchemy 2.x + Alembic (`psycopg[binary]` for PostgreSQL; SQLite supported for isolated automated tests)
- **Authentication & Security:** Argon2id (`argon2-cffi`), HttpOnly JWT access cookies + rotating refresh token families (`PyJWT`), double-submit `X-CSRF-Token`, sliding-window rate limiter, magic-byte attachment inspection, HMAC-signed temporary download URLs, CSV formula escaping
- **Testing:** Pytest + FastAPI `TestClient` (`httpx`)

---

## Architecture Layout

- `alembic.ini` & `alembic/` — Schema migration configuration and initial `0001_initial_schema.py` migration
- `app/core/` — `config.py` (Pydantic settings), `security.py`, `rate_limit.py`, `logging.py`, `exceptions.py`, `responses.py`
- `app/db/` — `base.py` (UUID & UTC timestamp mixins), `session.py`, `seed.py` (idempotent 7 roles, 36 permissions, 6 initial departments, safe settings — zero fake users or SLA deadlines)
- `app/models/` — Normalized ORM models across `auth.py`, `master_data.py`, `tickets.py`, `comms.py` (25 tables)
- `app/services/` — RBAC context & IDOR checks (`rbac.py`), ticket lifecycle state machine & SLA policy matcher (`tickets.py`), append-only audit logger (`audit.py`), notification emitter (`notifications.py`)
- `app/integrations/` — `storage/local_private.py` (HMAC-signed downloads outside static roots), `email/provider.py` (explicitly disabled unless SMTP configured)
- `app/api/` — Dependency guards (`deps.py`) and v1 REST routers under `app/api/v1/endpoints/` (`health.py`, `auth.py`, `users.py`, `master_data.py`, `tickets.py`, `governance.py`)
- `app/cli.py` — CLI bootstrap commands (`seed`, `create-principal`)
- `tests/` — Isolated pytest suite (`conftest.py`, `test_migrations_and_health.py`, `test_auth_and_rbac.py`, `test_tickets_and_workflow.py`, `test_attachments_sla_analytics_audit.py`)

---

## Local Setup & Running

### 1. Install Dependencies

```bash
cd backend
python -m pip install -r requirements.txt
```

### 2. Configure Environment Variables

Copy `../.env.example` to `../.env` and set your PostgreSQL `DATABASE_URL`, `JWT_SECRET_KEY`, and `STORAGE_SIGNING_SECRET`. Never commit real secrets.

```bash
# Example strong secrets
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

### 3. Apply Database Migrations & Seed Baseline Data

```bash
cd backend
python -m alembic upgrade head
python -m app.cli seed
```

To interactively bootstrap the initial **Principal – Super Admin** account (no hardcoded passwords):

```bash
python -m app.cli create-principal
```

### 4. Start the API Server

```bash
cd backend
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Interactive OpenAPI docs are available in non-production environments at `http://127.0.0.1:8000/docs`.

---

## Running Backend Tests

Tests run against isolated temporary SQLite databases (with `PRAGMA foreign_keys=ON` and full Alembic migrations) so they never alter your development or production PostgreSQL database:

```bash
cd backend
python -m pytest -v
```

To manually test Alembic upgrade/downgrade against a temporary SQLite database:

```bash
cd backend
python -m alembic -x db_url=sqlite:///./temp_verify.db upgrade head
python -m alembic -x db_url=sqlite:///./temp_verify.db downgrade base
```
