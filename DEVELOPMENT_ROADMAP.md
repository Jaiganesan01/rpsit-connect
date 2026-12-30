# RPSIT CONNECT — Development Roadmap

**Document Version:** 1.0 (Prompt 01 Baseline)  
**Approach:** Incremental, vertically integrated milestones with verification gates at every phase.

---

## Current Status

- **Completed:** Prompt 01 — Complete Project Foundation & Architecture (specifications, contracts, security guidelines, `.env.example`, `.gitignore`, initial folder skeleton).
- **Next Up:** **Prompt 02 — UI/UX Design System & Frontend Shell.**

---

## Phased Delivery Plan

### Phase 0 — Foundation & Architecture *(Complete — Prompt 01)*
- Repository inspection and runtime verification
- Architecture, requirements, database, API, security, and roadmap specifications
- `.env.example` and `.gitignore`
- Clean unified frontend/backend folder skeleton

**Exit Criteria:** All architectural documents consistent; zero hardcoded secrets or invented college data; ready for Prompt 02.

---

### Phase 1 — UI/UX Design System & Responsive Shell *(Prompt 02)*
- Initialize Vite + React + TypeScript + Tailwind CSS inside `frontend/`
- Configure design tokens (`#142B45`, `#2878B9`, `#16A36A`, `#E8A33B`, `#D94C4C`, `#F5F7FA`), typography (`Inter` + Tamil font support), and spacing scale
- Build reusable, accessible UI primitives (buttons, inputs, selects, modals/drawers, badges, tables, tabs, cards, alerts, skeletons, empty states)
- Build responsive enterprise layout shell (collapsible sidebar, top bar, mobile bottom/drawer navigation)
- Wire i18n scaffolding (`en` / `ta` dictionaries)
- Ensure zero non-functional dead buttons

**Exit Criteria:** TypeScript compiles cleanly; responsive desktop/tablet/mobile shell verified; WCAG contrast checks pass for core tokens.

---

### Phase 2 — Backend Core, Database & Migrations
- Initialize FastAPI app factory, Pydantic Settings, structured JSON logging, request-ID middleware, and `/health/*` endpoints
- Configure local Docker Compose for PostgreSQL 16+ and private S3-compatible storage (MinIO)
- Implement SQLAlchemy 2.0 async models matching `DATABASE_DESIGN.md`
- Create initial Alembic migration + safe bootstrap seed (7 roles, permissions matrix, 6 initial departments)
- Implement secure CLI command to bootstrap initial Principal/Admin account (no hardcoded passwords)

**Exit Criteria:** Migrations upgrade/downgrade cleanly on empty PostgreSQL; unit tests cover model constraints.

---

### Phase 3 — Authentication, RBAC & User Management
- Argon2id password hashing, HttpOnly cookie JWT + rotating `user_sessions`, CSRF double-submit verification, login rate limiting & lockout
- Forced first-login password change flow
- Backend RBAC dependencies (permission + department/ownership scope)
- Admin user provisioning & role-scoping endpoints + frontend Auth & User Management screens
- Append-only audit logging middleware/service

**Exit Criteria:** Comprehensive Pytest security tests prove unauthenticated, cross-user, and cross-department requests are denied; Playwright E2E verifies login → forced password change → logout.

---

### Phase 4 — Master Data Management (Departments, Categories, Locations, SLA Policies)
- CRUD & soft-deactivation APIs and admin UI for departments, categories (with Tamil labels), hierarchical locations, and configurable SLA policies
- Verify adding new departments/categories works without code changes

**Exit Criteria:** Admin can configure locations, categories, and approved SLA policies dynamically.

---

### Phase 5 — Core Ticket Management & Lifecycle
- Ticket creation (text-first), listing with filters/pagination, detail view, timeline
- Strict state machine service (`submitted → ai_classified → pending_assignment → assigned → in_progress → resolved → verified_closed`, `reopened`, `rejected` with mandatory reason)
- Optimistic concurrency (`version`), assignment/reassignment history, public vs. internal comments
- Private S3-compatible upload service with magic-byte validation and short-lived signed URLs
- Role-scoped portals: Student, Faculty/Staff, Technician, HOD/Facility Manager

**Exit Criteria:** Pytest covers every legal/illegal lifecycle transition and internal-comment isolation; Playwright covers report → assign → progress → resolve → verify.

---

### Phase 6 — Notifications, Feedback & Verification
- In-app notification inbox, unread badge, deep links
- Pluggable email notification adapter + background retry worker
- Resolution verification, reopen workflow, and 1–5 star feedback collection

**Exit Criteria:** Lifecycle events reliably generate in-app notifications and queued emails without blocking core requests.

---

### Phase 7 — Pluggable AI Intake (Voice AI, Vision AI, Classification & Smart Routing)
- Implement provider interfaces (`SpeechToTextProvider`, `VisionAnalysisProvider`, `ClassificationProvider`) and config-driven registry
- Multilingual STT integration (Tamil, English, Tanglish)
- Camera capture / image upload + Vision AI defect analysis
- LLM structured draft classification + smart department/priority suggestion
- Human-in-the-loop review screen (explicit user confirmation strictly required on both UI and API)
- `ai_analysis_logs` tracking, confidence indicators, and graceful manual fallback when providers fail or are disabled

**Exit Criteria:** Real configured providers tested safely; zero silent AI submission; manual submission still works when AI is unreachable.

---

### Phase 8 — SLA Monitoring, Escalations & Background Worker
- PostgreSQL-safe background worker scanning due timestamps (`SKIP LOCKED`)
- `on_track`, `at_risk`, `breached`, `met` calculation using admin-approved SLA policies
- Idempotent escalation events + notifications to Facility Manager / HOD / Principal
- Draft media cleanup job for abandoned uploads

**Exit Criteria:** Integration tests verify SLA warning/breach idempotency and escalation notifications.

---

### Phase 9 — Executive Dashboards, Analytics, Audit Viewer & Reports
- Principal & System Admin executive dashboards
- HOD & Facility Manager departmental performance views
- Time-series trends, SLA compliance charts, backlog breakdowns, feedback ratings
- Sanitized CSV exports + filterable Audit Log viewer

**Exit Criteria:** All analytics queries strictly respect caller scope; CSV export handles formula-injection characters safely.

---

### Phase 10 — PWA Hardening, Localization Completion & Production Readiness
- Web App Manifest, app icons, service worker caching strategy (app shell only — never cache authenticated API secrets or private media!), offline fallback page, install/update prompts
- Complete English and Tamil UI translations & review with RPSIT stakeholders
- Full CI/CD GitHub Actions pipelines (lint, typecheck, Pytest, Playwright, security/dependency scan, container builds)
- HTTPS reverse proxy config, CSP/HSTS headers, backup/restore drill, load testing, and institutional UAT

**Exit Criteria:** Lighthouse PWA/accessibility baseline verified; backup restore drill documented; RPSIT admin sign-off on locations, staff directories, SLA policies, and AI vendor approvals.
