# RPSIT CONNECT

> **One Campus. One Platform. Faster Solutions.**

**RPSIT CONNECT** is a unified, AI-powered Smart Campus Complaint, Maintenance & Service Management Platform for **R P Sarathy Institute of Technology (RPSIT)**.

It connects students, faculty, staff, technicians, department heads, facility managers, system administrators, and the Principal through one responsive web application and installable Progressive Web App (PWA).

---

## Project Status

- **Current Phase:** Prompt 20 — Final Integration, Production Deployment & Launch Readiness (completed; Prompt 15 AI Chatbot Assistant intentionally skipped)
- **Next Phase:** Provision target production host/PostgreSQL/S3/SMTP/AI credentials and execute live staging smoke test.

### Running & Testing the Frontend Locally

```bash
cd frontend
npm install
npm run dev             # Local development (Service Worker disabled during dev HMR)
npm run typecheck       # TypeScript check
npm run test:auth       # Auth policy, role redirection & API client unit tests
npm run test:student    # Student validation, upload rules & API integration tests
npm run test:faculty    # Faculty permission gating & API integration tests
npm run test:technician # Technician SLA, resolution, delay & API integration tests
npm run test:admin      # Admin RBAC hierarchy, CSV injection safety & API tests
npm run test:voice      # Multilingual voice intake API & fallback unit tests
npm run test:vision          # Vision image analysis API & validation unit tests
npm run test:classification  # Centralized AI classification API & fallback unit tests
npm run test:routing         # Explainable smart routing API & conflict-error unit tests
npm run test:intelligence    # Predictive analytics, recommendations & automation API unit tests
npm run test:notifications   # Real-time notifications, preferences & delivery API unit tests
npm run test:analytics       # Executive BI, multi-format reports & schedules API unit tests
npm run build        # Production build with code splitting
npm run preview      # Production preview (enables Service Worker & PWA install testing)
npm run verify:pwa   # Verify manifest, icons, offline.html, and sw.js safety rules
```

> **Note:** Service Workers require HTTPS in production (browsers allow `localhost` for testing). During local Vite dev (`npm run dev`), `/api` and `/health` proxy automatically to `http://127.0.0.1:8000`.

### Running & Testing the Backend Locally

```bash
cd backend
python -m pip install -r requirements.txt
python -m alembic upgrade head
python -m app.cli seed
python -m app.cli create-principal   # Interactive initial Principal bootstrap
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
python -m pytest -v                  # Isolated backend test suite (SQLite temp DBs)
```

> **Note on Voice & Pending Integrations:**
> - **Multilingual Voice Processing (Prompt 11):** Set `SPEECH_PROVIDER` (`groq` or `openai` or `openai_compatible`), `SPEECH_API_KEY`, `SPEECH_MODEL` (e.g., `whisper-large-v3` or `whisper-1`), and `SPEECH_LANGUAGE_MODE=auto` in `.env` to enable live Tamil / English / Tanglish transcription. Unconfigured servers fail closed while preserving manual text submission.
> - **Known Voice Recognition Limits:** Background noise and heavily colloquial Tanglish (Tamil written in English phonetics) can yield mixed spelling or lower segment confidence; low-confidence segments are flagged for mandatory user review before submission.
> - **Camera & Vision AI Analysis (Prompt 12):** Set `VISION_PROVIDER` (`openai`, `groq`, or `openai_compatible`), `VISION_API_KEY`, and `VISION_MODEL` (e.g., `gpt-4o-mini` or `qwen/qwen3.8-27b`) in `.env` to enable evidence-based photo analysis. Pillow validates JPEG/PNG/WebP integrity & dimensions server-side; unconfigured servers fail closed (`503 AI_PROVIDER_UNCONFIGURED`) while keeping manual photo upload and submission working.
> - **Known Vision Limitations:** Blur, poor lighting, or occluded angles return `uncertain` with explicit `limitations`. Non-visible faults (e.g., internal wiring/plumbing) and room IDs are never guessed.
> - **Centralized AI Complaint Classification (Prompt 13):** Set `CLASSIFIER_PROVIDER` (or `LLM_PROVIDER`), `CLASSIFIER_API_KEY` (or `LLM_API_KEY`), and `CLASSIFIER_MODEL` in `.env` to enable multilingual/multimodal classification fusing text, voice transcripts, and image observations. Suggestions are validated strictly against active DB departments/categories/subcategories with qualitative confidence labels (`high`, `medium`, `low`, `insufficient_information`), safety flags, contradiction alerts, and mandatory human confirmation.
> - **AI Smart Routing & Intelligent Technician Assignment (Prompt 14):** Deterministic, explainable department recommendation and technician ranking built on Prompt 13 classification results, active departments, verified technician skills, real open workloads, recorded availability (`unknown` when unrecorded — never assumed available), and configured SLA urgency (`not_configured` when unset). Human approval is enforced by default (`auto_assign_enabled=false`), scoring weights are configurable by administrators (`PATCH /api/v1/routing/config`), overrides/rejections require mandatory reasons, and assignment updates use optimistic concurrency (`expected_version`) with append-only audit logs.
> - **AI Intelligence, Predictive Analytics & Workflow Automation (Prompt 16):** Explainable recurring-pattern clustering, verified-location hotspot insights, statistical inter-arrival maintenance estimates (explicitly reporting `"Insufficient historical data for reliable prediction."` when below threshold), configurable anomaly detection, SLA monitoring (`"SLA not configured"` when unset), non-destructive duplicate detection, optional configurable asset registry, human-approved preventive maintenance recommendations (with ticket conversion), and idempotent low-risk workflow automation rules with loop guards. Opt-in background scheduler is controlled via `INTELLIGENCE_SCHEDULER_ENABLED=false` (default off in dev/test) and `INTELLIGENCE_SCHEDULE_INTERVAL_MINUTES=60`. Prompt 15 (AI Chatbot Assistant) is intentionally skipped.
> - **Real-Time Notifications & Communications (Prompt 17):** Authenticated WebSocket notifications (`/api/v1/ws/notifications`) with automatic 30s polling fallback, per-user notification preferences, category filtering & archiving, HTML-escaped bilingual templates (`en`/`ta`), configurable SMTP email delivery (`EMAIL_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM_ADDRESS`) with exponential backoff retries & manual admin retry queue, Web Push subscription management (`PUSH_ENABLED`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), and role/department-scoped announcements.
> - **Advanced Analytics & Comprehensive Reporting (Prompt 18):** Unified metric engine powering the Principal/Admin/HOD analytics workspace (`executive-overview`, multi-granularity `daily`/`weekly`/`monthly`/`quarterly`/`yearly` trends, department/technician/location/SLA/feedback/AI/notification breakdowns), interactive line/bar/donut charts with table-view toggle, 10 report types with preview, formula-safe CSV, formatted XLSX (`openpyxl`), and PDF (`reportlab`) exports stored in private storage, plus idempotent scheduled reports.
> - **Security, CI/CD & Recovery Readiness (Prompt 19):** Enforced `Cache-Control: no-store` on `/api/v1/*`, `Permissions-Policy`, 25 MB early `PAYLOAD_TOO_LARGE` rejection, revoked-session WebSocket closure, rate-limited intelligence runs & report exports, non-secret `/health/ready` subsystem checks, GitHub Actions CI ([ci.yml](./.github/workflows/ci.yml)), and PostgreSQL + private storage backup/restore scripts ([RECOVERY_RUNBOOK.md](./infra/backups/RECOVERY_RUNBOOK.md)).
> - **Pending External Configuration:** Production PostgreSQL, live SMTP, VAPID Web Push keys, S3/MinIO storage, and AI provider keys (`SPEECH_*`, `VISION_*`, `CLASSIFIER_*`) are configured via `.env` at deployment time. TOTP MFA (`/api/v1/auth/mfa/verify`) remains optional until enabled by institutional policy.

---

## Core Capabilities (Planned)

- **Multi-Modal Issue Reporting:** Text descriptions, voice input (Tamil, English, Tanglish), camera capture, and image uploads.
- **Human-in-the-Loop AI:** Configurable speech-to-text, LLM extraction/classification, vision analysis, and smart department/priority routing. **Users always review and confirm AI-generated complaint details before submission.**
- **End-to-End Ticket Lifecycle:** `Submitted → AI Classified → Pending Assignment → Assigned → In Progress → Resolved → Verified / Closed`, plus `Reopened` and `Rejected` (mandatory reason).
- **Backend-Enforced RBAC:** 7 scoped roles with Principal as Super Admin.
- **Initial Extensible Departments:**
  1. Water & Sanitation
  2. IT & Network
  3. Classroom Maintenance
  4. Housekeeping
  5. Electrical
  6. Civil & Infrastructure
- **Enterprise Operations:** SLA tracking and escalations, private object storage with signed URLs, in-app and email notifications, verification feedback, and immutable audit logs.
- **Installable PWA & Bilingual Readiness:** Mobile-first responsive UI with English and Tamil localization readiness.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React, TypeScript, Tailwind CSS, Vite, PWA (Service Worker + Web App Manifest) |
| **Backend** | Python 3.12+, FastAPI, SQLAlchemy 2.x, Alembic, Pydantic v2 |
| **Database** | PostgreSQL 16+ (SQLite supported for isolated automated backend tests) |
| **AI Layer** | Pluggable providers for Multilingual STT (Tamil/English/Tanglish), LLM Classification, and Vision Analysis |
| **Object Storage** | Private local file storage with HMAC-signed URLs (configurable for S3-compatible storage) |
| **Notifications** | In-app notification center + configurable email provider |
| **Testing & CI/CD** | Pytest (backend), Playwright (frontend E2E), GitHub Actions |

---

## Repository Structure

```text
RPSIT Connect/
├── README.md                    # Project overview and navigation
├── PROJECT_REQUIREMENTS.md      # Functional & non-functional requirements, roles, assumptions
├── SYSTEM_ARCHITECTURE.md       # System design, AI pipeline, module boundaries, folder layout
├── DATABASE_DESIGN.md           # Normalized PostgreSQL schema, ERD, constraints, indexing
├── API_CONTRACTS.md             # REST conventions, envelopes, endpoint catalog, error codes
├── SECURITY_GUIDELINES.md       # Auth, RBAC, upload security, privacy, compliance checklist
├── DEVELOPMENT_ROADMAP.md       # Phased delivery plan from Prompt 02 through production
├── .env.example                 # Environment variable template (no real secrets)
├── .gitignore                   # Git ignore rules for Node, Python, IDE, and local secrets
├── frontend/                    # React + TypeScript + Tailwind + PWA application skeleton
├── backend/                     # FastAPI + SQLAlchemy + Alembic service skeleton
├── infra/                       # Deployment, containerization, reverse proxy & backup configs
├── scripts/                     # Local setup, maintenance, and verification scripts
└── .github/workflows/           # GitHub Actions CI/CD workflow definitions
```

---

## Documentation Index

1. [PROJECT_REQUIREMENTS.md](./PROJECT_REQUIREMENTS.md) — Vision, scope, user roles, ticket lifecycle, initial departments, functional/non-functional requirements, and open institutional assumptions.
2. [SYSTEM_ARCHITECTURE.md](./SYSTEM_ARCHITECTURE.md) — High-level architecture, modular monolith rationale, pluggable AI architecture, notification/SLA flow, frontend & backend module layout, and deployment topology.
3. [DATABASE_DESIGN.md](./DATABASE_DESIGN.md) — Entity-relationship diagram, full normalized PostgreSQL table definitions, indexes, constraints, migration conventions, and seed strategy.
4. [API_CONTRACTS.md](./API_CONTRACTS.md) — Versioning, auth/session protocol, standard request/response envelopes, pagination/filtering, full REST endpoint catalog, and error codes.
5. [SECURITY_GUIDELINES.md](./SECURITY_GUIDELINES.md) — Threat model, Argon2id hashing, cookie/session & CSRF security, RBAC enforcement rules, upload hardening, signed URLs, audit logging, and backup/recovery policy.
6. [DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md) — Milestone-by-milestone implementation roadmap with exit criteria and testing gates.
7. [PRODUCTION_DEPLOYMENT.md](./PRODUCTION_DEPLOYMENT.md) | [ENVIRONMENT_CONFIGURATION.md](./ENVIRONMENT_CONFIGURATION.md) | [DATABASE_MIGRATION_GUIDE.md](./DATABASE_MIGRATION_GUIDE.md) | [BACKUP_AND_RESTORE.md](./BACKUP_AND_RESTORE.md) | [DEPLOYMENT_RUNBOOK.md](./DEPLOYMENT_RUNBOOK.md) | [INCIDENT_RESPONSE_GUIDE.md](./INCIDENT_RESPONSE_GUIDE.md)
8. User Guides: [ADMIN_USER_GUIDE.md](./ADMIN_USER_GUIDE.md) | [STUDENT_USER_GUIDE.md](./STUDENT_USER_GUIDE.md) | [STAFF_USER_GUIDE.md](./STAFF_USER_GUIDE.md) | [TECHNICIAN_USER_GUIDE.md](./TECHNICIAN_USER_GUIDE.md)

---

## Verified Local Environment (Baseline)

Inspected during Prompt 01 setup:

- **Git:** `2.56.0`
- **Node.js:** `20.17.0`
- **npm:** `10.8.2`
- **Python:** `3.12.10`

Backend database tables, Alembic migrations, core FastAPI APIs, and RBAC enforcement are active; S3-compatible storage adapters, SMTP email providers, and AI engine providers are configured via `.env` as they are enabled in subsequent phases (see [DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md)).

---

## Configuration

Copy `.env.example` to `.env` once local backend/frontend development begins. **Never commit real credentials, API keys, or `.env` files to version control.**

---

## Key Architectural Decisions

- **Single unified repository & modular monolith backend:** Simplifies atomic transactions, strict RBAC consistency, Alembic migrations, and CI/CD for a single campus platform while preserving clean internal domain boundaries.
- **No silent AI submissions:** AI endpoints produce draft suggestions only; explicit user review and confirmation are enforced before ticket creation.
- **Backend-enforced authorization:** Frontend role checks are strictly UX hints; every API endpoint enforces authentication, RBAC permission, and object-level scope on the server.
- **No invented institutional data:** Building names, room inventories, staff directories, official escalation windows, and approved SLA timings are tracked as configurable database records and documented assumptions rather than hardcoded facts.
