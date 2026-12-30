# RPSIT CONNECT — System Architecture

**Document Version:** 1.0 (Prompt 01 Baseline)  
**Architecture Style:** Unified Monorepo — Modular Monolith Backend + SPA/PWA Frontend

---

## 1. Architectural Vision & Rationale

RPSIT CONNECT is built as **one unified application** inside a single repository with cleanly separated domain modules:

- **Why a Modular Monolith (and not microservices)?**
  - Ticket lifecycle transitions, status history, assignments, SLA calculations, and audit logs require strong **ACID transactional integrity** inside PostgreSQL.
  - A single FastAPI service with strict module boundaries minimizes operational complexity, deployment cost, and cross-service auth bugs while remaining easy to scale horizontally behind a reverse proxy.
  - Internal interfaces (AI providers, object storage, email delivery) are abstracted behind clean Python protocols so heavy workloads or providers can be swapped or extracted into background workers without rewriting domain logic.

---

## 2. High-Level System Context

```mermaid
flowchart TB
    subgraph Clients["Client Layer (Responsive Web + Installable PWA)"]
        WEB["React + TypeScript + Tailwind PWA"]
    end

    subgraph Edge["Edge / Reverse Proxy"]
        PROXY["HTTPS Reverse Proxy (TLS, Security Headers, Rate Limits)"]
    end

    subgraph App["Backend Application (FastAPI Modular Monolith)"]
        API["REST API Layer (/api/v1)"]
        AUTH["Auth & RBAC Guard"]
        CORE["Domain Services (Tickets, Routing, SLA, Users, Feedback, Audit)"]
        AI_SVC["AI Orchestrator (Draft-Only Analysis)"]
        BG["Background Task / Job Runner"]
    end

    subgraph Adapters["Pluggable External Adapters"]
        STT["STT Provider (Tamil / English / Tanglish)"]
        LLM["LLM Classification Provider"]
        VIS["Vision Analysis Provider"]
        MAIL["Email Provider (SMTP / API)"]
    end

    subgraph Data["Data & Private Storage Layer"]
        DB[("PostgreSQL 16+")]
        OBJ[("Private S3-Compatible Object Storage")]
    end

    WEB -->|HTTPS + Cookies + CSRF| PROXY
    PROXY --> API
    API --> AUTH
    AUTH --> CORE
    AUTH --> AI_SVC
    CORE --> DB
    CORE --> OBJ
    CORE --> BG
    BG --> MAIL
    BG --> DB
    AI_SVC --> STT
    AI_SVC --> LLM
    AI_SVC --> VIS
    AI_SVC --> DB
```

---

## 3. Application Modules & Responsibilities

The 16 core platform modules map cleanly across frontend features and backend domains:

| Module | Backend Domain | Frontend Feature | Core Responsibility |
| --- | --- | --- | --- |
| 1. Auth & User Management | `auth`, `users` | `features/auth`, `features/users` | Sign-in/out, session rotation, first-login forced password change, staff provisioning |
| 2. Student Portal | `tickets`, `notifications`, `feedback` | `features/portal-student` | Simplified reporting, my-ticket tracking, verification, feedback |
| 3. Faculty & Staff Portal | `tickets`, `notifications`, `feedback` | `features/portal-faculty` | Reporting with classroom/lab context, tracking, verification |
| 4. Technician Portal | `tickets`, `attachments` | `features/portal-technician` | Assigned work queue, progress logs, evidence upload, resolution notes |
| 5. HOD & Dept Management | `departments`, `tickets`, `analytics` | `features/departments` | Dept overview, assignment oversight, category/team management, escalations |
| 6. Principal & Admin Dashboard | `analytics`, `admin`, `audit` | `features/dashboard`, `features/admin` | Executive KPIs, cross-dept monitoring, system configuration, RBAC management |
| 7. Complaint / Ticket Management | `tickets`, `comments`, `attachments` | `features/tickets` | Core CRUD, state machine transitions, assignments, comments, timeline |
| 8. Voice AI | `ai/stt` | `features/ai-intake` | Audio capture/upload, multilingual STT (Tamil, English, Tanglish) |
| 9. Camera & Vision AI | `ai/vision` | `features/ai-intake` | Camera capture/upload, defect/scene analysis, severity & hazard cues |
| 10. Classification & Smart Routing | `ai/classifier`, `routing` | `features/ai-intake` | Structured field extraction, dept/category/priority suggestions, routing rules |
| 11. SLA & Escalation Management | `sla` | `features/sla` | SLA policies, due-date calculations, breach detection, escalation events |
| 12. Notifications | `notifications` | `features/notifications` | In-app notifications, unread counters, email dispatch queue |
| 13. Analytics & Reports | `analytics` | `features/analytics` | Role-scoped aggregations, trends, SLA compliance, exports |
| 14. Feedback & Verification | `feedback` | `features/feedback` | Resolution confirmation, reopen flow, rating & comment capture |
| 15. Audit Logs | `audit` | `features/audit` | Immutable security & operational event log, filtered admin/principal viewer |
| 16. PWA Management | *(Frontend-centric)* | `app/pwa` | Manifest, service worker lifecycle, update prompt, offline status & fallback |

---

## 4. Human-in-the-Loop AI Architecture

AI must **assist, never silently act**. All AI operations are strictly draft/suggestion pipelines invoked **before** final ticket creation.

```mermaid
sequenceDiagram
    actor User
    participant UI as PWA Frontend
    participant API as FastAPI Backend
    participant Store as Private Object Storage
    participant AI as Pluggable AI Providers
    participant DB as PostgreSQL

    User->>UI: Provide text, voice recording, and/or camera image
    UI->>API: Upload draft media (validated type/size)
    API->>Store: Store under quarantined/draft prefix
    API->>AI: Invoke STT (ta/en/tanglish) / Vision / LLM Classification
    AI-->>API: Structured suggestion + confidence + provider metadata
    API->>DB: Record entry in ai_analysis_logs
    API-->>UI: Return draft fields (title, summary, category, dept, priority, cues)
    UI->>User: Present editable review screen (clearly labeled as AI suggestions)
    User->>UI: Review, edit if needed, and click "Confirm & Submit"
    UI->>API: POST /api/v1/tickets (confirmed fields + draft_id)
    API->>DB: Transaction: create ticket, link attachments, record status history & audit log
    API-->>UI: 201 Created (ticket_number, current status)
```

### Pluggable Provider Abstraction (Updated in Prompt 11)

All AI services implement abstract interfaces inside `backend/app/integrations/ai/`:

| Interface | Responsibilities | Config Env Vars |
| --- | --- | --- |
| `SpeechToTextProvider` (`speech.py`) | Implemented via `OpenAICompatibleWhisperProvider` supporting Groq Whisper (`whisper-large-v3`), OpenAI Audio (`whisper-1` / `gpt-4o-transcribe`), and OpenAI-compatible self-hosted Whisper endpoints; performs script + Tanglish language detection (`ta`, `en`, `mixed`, `tanglish`, `uncertain`), segment confidence analysis, and English technical-term preservation | `SPEECH_PROVIDER`, `SPEECH_MODEL`, `SPEECH_API_KEY`, `SPEECH_BASE_URL`, `SPEECH_LANGUAGE_MODE` |
| `voice_extraction.py` | Extracts structured fields (`possible_title`, `mentioned_issue`, `mentioned_location`, `mentioned_equipment`, active `department`/`category` match, `missing_information`) using optional configured LLM JSON mode or non-inventive deterministic catalog matching; never fabricates building names or priorities | `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` |
| `VisionAnalysisProvider` (`vision.py`) | Implemented via `OpenAICompatibleVisionProvider` supporting OpenAI Vision (`gpt-4o-mini`), Groq Vision (`qwen/qwen3.8-27b`), and OpenAI-compatible multimodal endpoints via Base64 Data URLs + JSON mode; Pillow integrity & dimension validation (`security.py`); multimodal conflict check against preserved voice transcripts | `VISION_PROVIDER`, `VISION_MODEL`, `VISION_API_KEY`, `VISION_BASE_URL`, `VISION_MAX_IMAGE_SIZE` |
| `ClassificationProvider` (`classifier.py`, `services/classification.py`) | Implemented centralized multimodal classifier fusing text + Prompt 11 voice transcript + Prompt 12 vision observations; validates active DB `department`/`category`/`subcategory` hierarchy (`MANUAL_CLASSIFICATION_REQUIRED` fallback), flags safety hazards, detects contradictions, checks missing location info, and uses qualitative confidence levels (`high`, `medium`, `low`, `insufficient_information`) | `CLASSIFIER_PROVIDER` (or `LLM_PROVIDER`), `CLASSIFIER_MODEL`, `CLASSIFIER_API_KEY`, `CLASSIFIER_BASE_URL` |

### Voice Audio & Vision Image Storage, Retention & Known Limitations

- **Private Storage & Retention:** Draft recordings and photos are stored in private non-static storage (`ticket_attachments` with `ticket_id=None`, `expires_at` based on `VOICE_AUDIO_RETENTION_HOURS` / `VISION_IMAGE_RETENTION_HOURS`), linked on confirmed submission (`expires_at=None`) or purged when discarded/expired.
- **Known Language Recognition Limitations:** Whisper-based models perform best on clear single-speaker audio in Tamil script or English; heavy classroom background noise, rapid overlapping Tanglish colloquialisms, or regional proper nouns may produce lower confidence scores (`low_confidence=true`) and are explicitly flagged for mandatory human review.
- **Known Vision Analysis Limitations:** Multimodal vision models can only assess clearly visible exterior defects; blurry, dark, or occluded images return `analysis_status="uncertain"` with `limitations`. Hidden electrical faults, internal pipe blockages, or exact campus room numbers cannot be inferred from photos and require user review/confirmation.

### Key Safety & Reliability Controls

- **Strict Schema Validation:** All LLM outputs are validated with Pydantic v2; unrecognized department/category IDs are discarded rather than crashing or creating fake records.
- **Confidence Thresholds:** Low-confidence suggestions are clearly flagged to the user for manual selection.
- **Graceful Fallback:** If `AI_ENABLED=false` or a provider times out/errors, the user can immediately complete and submit the complaint manually.
- **No Silent Mutations:** Draft analysis never inserts a row into `tickets`.
- **Provider Independence:** Switching from one vendor/self-hosted model to another requires only writing/selecting a provider adapter and updating environment variables.
- **Auditability:** `ai_analysis_logs` tracks provider name, model, prompt version, latency, confidence, and whether the user accepted or overrode suggestions.

---

## 5. Planned Folder Structures

### 5.1 Root Repository Layout

```text
RPSIT Connect/
├── README.md
├── PROJECT_REQUIREMENTS.md
├── SYSTEM_ARCHITECTURE.md
├── DATABASE_DESIGN.md
├── API_CONTRACTS.md
├── SECURITY_GUIDELINES.md
├── DEVELOPMENT_ROADMAP.md
├── .env.example
├── .gitignore
├── .github/
│   └── workflows/               # CI/CD pipelines (lint, typecheck, pytest, playwright, build)
├── infra/
│   ├── docker/                  # Dockerfiles & local compose (PostgreSQL, MinIO, etc.)
│   ├── nginx/                   # Reverse proxy configuration templates
│   └── backups/                 # Backup/restore documentation & scripts
├── scripts/                     # Developer utilities (env check, seed runners)
├── frontend/                    # Unified React + TypeScript + Tailwind + PWA app
└── backend/                     # Unified FastAPI + SQLAlchemy + Alembic service
```

### 5.2 Frontend Folder Structure (`frontend/`)

```text
frontend/
├── README.md
├── public/
│   ├── icons/                   # PWA app icons (192x192, 512x512, maskable)
│   └── offline.html             # Offline fallback page (created in PWA phase)
├── src/
│   ├── app/
│   │   ├── providers/           # Auth, Query, Theme, Toast, i18n providers
│   │   ├── router/              # Route definitions & UX role guards
│   │   └── pwa/                 # Service worker registration & update prompt
│   ├── assets/                  # Static branding assets (logos, illustrations)
│   ├── components/
│   │   ├── ui/                  # Design system primitives (Prompt 02)
│   │   ├── layout/              # Sidebar, top bar, mobile nav, page shells
│   │   ├── feedback/            # Loading skeletons, empty states, error boundaries
│   │   └── data-display/        # Tables, status badges, KPI cards, timelines
│   ├── features/
│   │   ├── auth/                # Login, forced password change, session expiry
│   │   ├── portal-student/      # Student home & quick report views
│   │   ├── portal-faculty/      # Faculty/staff reporting & tracking views
│   │   ├── portal-technician/   # Assigned queue & resolution workflow
│   │   ├── tickets/             # Shared ticket list, detail, create, comments, timeline
│   │   ├── ai-intake/           # Voice recorder, camera capture, AI draft review
│   │   ├── departments/         # Department, category, location & team management
│   │   ├── dashboard/           # Principal & role-aware executive dashboards
│   │   ├── admin/               # User provisioning, RBAC, system settings
│   │   ├── sla/                 # SLA policies & breach monitoring
│   │   ├── notifications/       # In-app notification drawer/page
│   │   ├── analytics/           # Charts, filters, trend reports
│   │   ├── feedback/            # Resolution verification & rating form
│   │   └── audit/               # Audit log viewer
│   ├── hooks/                   # Shared reusable React hooks
│   ├── i18n/
│   │   └── locales/
│   │       ├── en/              # English UI strings
│   │       └── ta/              # Tamil UI strings
│   ├── lib/                     # Utilities (date formatting, cn, validation helpers)
│   ├── services/                # Typed REST API client, CSRF & refresh interceptors
│   ├── styles/                  # Tailwind config tokens & global styles (Prompt 02)
│   └── types/                   # Shared TypeScript interfaces matching API_CONTRACTS.md
└── tests/
    └── e2e/                     # Playwright end-to-end tests
```

### 5.3 Backend Folder Structure (`backend/`)

```text
backend/
├── README.md
├── alembic/
│   └── versions/                # Timestamped/sequential database migrations
├── app/
│   ├── main.py                  # FastAPI app factory, middleware, router registration (future)
│   ├── core/                    # Config (Pydantic Settings), security, logging, rate limit, exceptions
│   ├── db/                      # SQLAlchemy async engine, session dependency, Base metadata
│   ├── models/                  # Normalized SQLAlchemy ORM models (single source of truth)
│   ├── schemas/                 # Pydantic v2 request/response DTOs
│   ├── api/
│   │   ├── deps.py              # Auth, current user, RBAC permission & scope dependencies
│   │   └── v1/
│   │       └── endpoints/       # Thin REST route handlers per domain
│   ├── services/                # Business logic, state machine, SLA, routing, audit recording
│   ├── repositories/            # Reusable SQLAlchemy query helpers (where complex)
│   ├── integrations/
│   │   ├── ai/                  # Pluggable STT, Vision & LLM adapters + registry
│   │   ├── storage/             # Private S3-compatible storage adapter + signed URL generator
│   │   └── email/               # Pluggable email delivery adapter
│   └── workers/                 # Scheduled/background jobs (SLA breach scan, email retry, cleanup)
└── tests/
    ├── unit/                    # Pure service, state machine & security unit tests
    ├── integration/             # DB + API + RBAC integration tests (Pytest)
    └── contract/                # Schema & API contract consistency tests
```

---

## 6. Cross-Cutting Architectural Standards

### 6.1 Database & Transaction Layer
- **ORM:** SQLAlchemy 2.0 (typed `Mapped[]` / `mapped_column()` declarative models) using async driver (`asyncpg`) with PostgreSQL 16+.
- **Migrations:** Alembic exclusively; `Base.metadata.create_all()` is never used in staging/production.
- **Unit of Work:** State-changing service methods commit ticket mutations, status history, assignment history, and audit log writes inside a single DB transaction.

### 6.2 Background Processing & SLA Monitoring
- Initial baseline supports an internal scheduled worker process (`backend/app/workers/`) polling PostgreSQL safely (row-level locking via `SKIP LOCKED`) for:
  - SLA warning (`at_risk`) and breach (`breached`) detection
  - Escalation event creation (idempotent via unique constraints)
  - Outbound email dispatch retries
  - Expired/abandoned AI draft media cleanup
- Keeping job state in PostgreSQL avoids adding Redis/Celery prematurely; a dedicated queue (e.g., Redis + Celery/Arq) can be introduced later if volume justifies it.

### 6.3 Storage & Media Architecture
- Uploaded files never touch the web server's public static directory.
- Private S3-compatible bucket prefixes:
  - `drafts/{yyyy}/{mm}/{draft_id}/...` — temporary AI draft media (lifecycle cleanup if abandoned)
  - `tickets/{ticket_id}/{attachment_id}.{ext}` — confirmed ticket evidence and attachments
- Clients receive short-lived pre-signed GET URLs generated only after backend RBAC/ownership verification.

### 6.4 UI/UX Design Token Baseline (Ready for Prompt 02)

| Token | Hex | Intended Role |
| --- | --- | --- |
| Deep Navy | `#142B45` | Sidebar, primary headers, high-authority surfaces |
| Primary Blue | `#2878B9` | Primary CTAs, active navigation, links, focus accents |
| Green | `#16A36A` | Resolved/verified statuses, success feedback, SLA on-track |
| Amber | `#E8A33B` | In-progress/pending warnings, SLA at-risk, medium priority |
| Red | `#D94C4C` | Critical priority, rejected, SLA breached, destructive actions |
| Background | `#F5F7FA` | Application workspace canvas behind crisp white cards |

### 6.5 Localization & Accessibility Architecture
- Frontend adopts `i18next`-compatible namespaced JSON resources (`en/`, `ta/`) with typography supporting Latin and Tamil scripts cleanly (e.g., `Inter` + `Noto Sans Tamil`).
- RTL is not required for English/Tamil; layout components use logical spacing (`ps-`, `pe-`, `ms-`, `me-`) and generous vertical line-height for Tamil glyph legibility.

### 6.6 Observability & Deployment Topology
- **Containerized Deployment:** Separate runtime containers for Frontend static assets (served via reverse proxy), Backend FastAPI API, Background Worker, and managed/dedicated PostgreSQL + S3-compatible storage.
- **Health Probes:** `/health/live` (process alive) and `/health/ready` (DB connectivity verified).
- **Structured Logging:** JSON logs containing `timestamp`, `level`, `request_id`, `user_id` (if authenticated), `route`, `status_code`, and `duration_ms`. Sensitive fields (passwords, tokens, raw media, API keys) are strictly redacted.

### 6.7 Explainable Smart Routing & Assignment Architecture (Prompt 14)
- **Service Layer (`backend/app/services/routing.py`):** Consumes Prompt 13 `ComplaintClassification` records (or falls back to active category/ticket department mappings) without repeating AI calls. Conflicting multimodal inputs, uncertain/insufficient classifications, missing active departments, or zero eligible technicians route directly to `manual_review_required`.
- **Deterministic Eligibility & Ranking:** Technicians are filtered by active account, department authorization (`User.department_id` or active `DepartmentMembership`), `is_routing_eligible`, availability (`on_leave`/`off_shift` excluded; missing records explicitly labeled `unknown`), and configured capacity (`max_active_tickets`). Eligible candidates are ranked transparently using configurable weights (`skill_match`, `workload_balance`, `availability`, `sla_urgency`), storing both `score_breakdown_json` and plain-language `explanation_text`.
- **Human-in-the-Loop Execution:** Human approval is enforced by default (`requires_human_approval=true`). Approval, department confirmation, override (mandatory reason), and rejection (mandatory reason) run atomically with optimistic concurrency (`expected_version`) and append-only audit logs.

### 6.8 Intelligence, Predictive Analytics & Workflow Automation (Prompt 16)
- **Service Modules (`backend/app/services/intelligence.py`):** `ComplaintPatternAnalyzer`, `LocationInsightService`, `PredictiveMaintenanceService`, `AnomalyDetectionService`, `DuplicateDetectionService`, `SLAIntelligenceService`, `PreventiveMaintenanceService`, `AIRecommendationService`, `WorkflowAutomationEngine`, and `IntelligenceOrchestrator`.
- **Explainable Statistical Approach:** Uses SQL aggregation, Jaccard text token similarity, configurable baseline comparisons, and inter-arrival time-series intervals before introducing black-box ML. Insufficient datasets return `insufficient_data` honestly; duplicate candidates never auto-merge or delete tickets.
- **Background Worker (`backend/app/workers/intelligence_worker.py`):** Opt-in background scheduler loop started in FastAPI `lifespan` only when `INTELLIGENCE_SCHEDULER_ENABLED=true` (and never in `test`), protected by a non-blocking overlap lock and responsive shutdown event.
- **Automation Safety:** Rules execute only allowlisted low-risk actions (`trigger_routing_recommendation`, `sla_breach_alert`, `pending_assignment_reminder`, `detect_duplicates`, `refresh_intelligence_insights`) with unique `idempotency_key`, bounded retries, and recursion depth loop guard. Prompt 15 (AI Chatbot Assistant) is intentionally skipped.

### 6.9 Real-Time Notifications & Multi-Channel Delivery (Prompt 17)
- **WebSocket & Polling Fallback:** `NotificationConnectionManager` (`backend/app/services/ws_notifications.py`) authenticates connections via JWT cookie/token on `WS /api/v1/ws/notifications`, isolates channels per `user_id`, supports multi-device sessions and `ping`/`pong` heartbeats, and pushes new in-app events post-commit. Frontend `useRealtimeNotifications` automatically falls back to 30s polling if WebSocket is unavailable.
- **Queued Multi-Channel Delivery:** `emit_notification` (`backend/app/services/notifications.py`) enforces `idempotency_key` deduplication and user `NotificationPreference` settings, delivers `in_app` immediately, and queues `email` (STARTTLS `SmtpEmailProvider`) and `push` (VAPID-ready `PushProvider`) asynchronously with exponential backoff (`2^attempt` min, `NOTIFICATION_MAX_RETRIES=3`) and attempt logging.

### 6.10 Unified Analytics & Multi-Format Reporting Architecture (Prompt 18)
- **Single Calculation Source (`backend/app/services/analytics.py`):** Executive KPIs, resolution averages/medians, SLA outcomes (`met`/`breached`/`approaching`/`not_configured`), feedback rates, and multi-granularity trends are computed identically for dashboards and exported reports.
- **Private Report Generation (`backend/app/services/reports.py`):** `build_report_dataset` feeds formula-safe CSV, styled multi-sheet XLSX (`openpyxl`), and PDF (`reportlab`) generators; outputs are persisted in private storage (`reports/` prefix) with SHA-256 checksums, 30-day retention expiry, and idempotent `ReportGenerationJob` scheduling.
