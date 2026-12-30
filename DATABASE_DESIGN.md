# RPSIT CONNECT — Database Design

**Document Version:** 1.0 (Prompt 01 Baseline)  
**Database Engine:** PostgreSQL 16+  
**ORM / Migrations:** SQLAlchemy 2.0 + Alembic

---

## 1. Design Principles

1. **Normalized relational schema (3NF)** — zero duplicated authoritative data across tables.
2. **Primary Keys:** UUIDv4 (`gen_random_uuid()` / Python `uuid4` or UUIDv7 when adopting Python/PG helper) for all externally exposed entities to prevent enumeration attacks.
3. **Timestamps:** `created_at` and `updated_at` stored as `TIMESTAMPTZ` (UTC).
4. **Soft Deletion / Deactivation:** Master data (`departments`, `categories`, `locations`, `sla_policies`, `users`) uses `is_active` (and optional `deleted_at`) so historical tickets and audit logs never lose referential integrity.
5. **Immutable Logs:** `ticket_status_history`, `audit_logs`, and `escalation_events` are append-only by application policy.
6. **Human-Readable Ticket Number:** Separate unique column `ticket_number` (e.g., `RPSIT-2026-000123`) generated via PostgreSQL sequence or atomic counter strategy, never used as the internal FK.
7. **Single Source of Truth:** All models live exclusively in `backend/app/models/` and evolve exclusively via Alembic migrations.

---

## 2. Entity-Relationship Overview

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : assigned_to
    departments ||--o{ user_roles : scopes
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : granted_by

    users ||--o{ user_sessions : authenticates
    departments ||--o{ categories : owns
    locations ||--o{ locations : parent_of
    departments ||--o{ sla_policies : configures
    categories ||--o{ sla_policies : refines

    users ||--o{ tickets : reports
    departments ||--o{ tickets : handles
    categories ||--o{ tickets : classifies
    locations ||--o{ tickets : locates
    sla_policies ||--o{ tickets : governs

    tickets ||--o{ ticket_attachments : stores
    tickets ||--o{ ticket_assignments : tracks
    tickets ||--o{ ticket_comments : discusses
    tickets ||--o{ ticket_status_history : logs
    tickets ||--o{ escalation_events : escalates
    tickets ||--o| feedback : receives
    tickets ||--o{ ai_analysis_logs : references
    tickets ||--o{ notifications : triggers

    users ||--o{ ticket_assignments : assigned_to
    users ||--o{ ticket_comments : authors
    users ||--o{ ticket_status_history : transitions
    users ||--o{ notifications : receives
    users ||--o{ feedback : submits
    users ||--o{ audit_logs : performs
```

---

## 3. Core Entities (15 Required Tables)

### 3.1 `users`
Stores all platform accounts (students, faculty, staff, technicians, HODs, facility managers, admins, Principal).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `email` | `VARCHAR(255)` | `UNIQUE`, `NOT NULL`, stored normalized lowercase |
| `institutional_id` | `VARCHAR(64)` | `UNIQUE`, nullable (roll number / employee code) |
| `full_name` | `VARCHAR(150)` | `NOT NULL` |
| `phone` | `VARCHAR(32)` | nullable |
| `preferred_language` | `VARCHAR(10)` | `NOT NULL`, default `'en'` (`en`, `ta`) |
| `password_hash` | `TEXT` | `NOT NULL` (Argon2id hash) |
| `must_change_password` | `BOOLEAN` | `NOT NULL`, default `false` (`true` for admin-provisioned staff) |
| `account_type` | `VARCHAR(30)` | `NOT NULL` (`student`, `faculty`, `staff`, `admin`) |
| `department_id` | `UUID` | FK → `departments.id`, nullable (home/academic or operational dept) |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` |
| `is_email_verified` | `BOOLEAN` | `NOT NULL`, default `false` |
| `failed_login_attempts` | `INTEGER` | `NOT NULL`, default `0` |
| `locked_until` | `TIMESTAMPTZ` | nullable (temporary lockout) |
| `last_login_at` | `TIMESTAMPTZ` | nullable |
| `password_changed_at` | `TIMESTAMPTZ` | nullable |
| `created_by` | `UUID` | FK → `users.id`, nullable (admin who provisioned account) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Indexes:** `UNIQUE(LOWER(email))`, `UNIQUE(institutional_id) WHERE institutional_id IS NOT NULL`, `(department_id, is_active)`.

---

### 3.2 `roles`
Canonical system roles (seeded via migration).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `key` | `VARCHAR(40)` | `UNIQUE`, `NOT NULL` (`principal`, `system_admin`, `hod`, `facility_manager`, `technician`, `student`, `faculty_staff`) |
| `name` | `VARCHAR(80)` | `NOT NULL` |
| `description` | `TEXT` | nullable |
| `is_system` | `BOOLEAN` | `NOT NULL`, default `true` (prevents accidental deletion) |
| `hierarchy_level` | `SMALLINT` | `NOT NULL` (higher = greater authority; e.g., Principal = 100) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

---

### 3.3 `permissions`
Fine-grained backend-enforced permissions using `resource:action[:scope]` naming.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `key` | `VARCHAR(80)` | `UNIQUE`, `NOT NULL` (e.g., `tickets:assign:department`, `audit_logs:read:all`) |
| `module` | `VARCHAR(40)` | `NOT NULL` (e.g., `tickets`, `users`, `departments`, `analytics`) |
| `description` | `TEXT` | `NOT NULL` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

---

### 3.4 `departments`
Operational maintenance/service departments (and optionally academic departments distinguished by `department_type` if later required; initial seed covers the 6 service departments).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `code` | `VARCHAR(40)` | `UNIQUE`, `NOT NULL` (e.g., `WATER_SANITATION`, `IT_NETWORK`) |
| `name` | `VARCHAR(120)` | `UNIQUE`, `NOT NULL` |
| `description` | `TEXT` | nullable |
| `head_user_id` | `UUID` | FK → `users.id`, nullable (current HOD) |
| `contact_email` | `VARCHAR(255)` | nullable |
| `is_service_department` | `BOOLEAN` | `NOT NULL`, default `true` (receives routed tickets) |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` |
| `display_order` | `SMALLINT` | `NOT NULL`, default `0` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

---

### 3.5 `locations`
Hierarchical campus locations (Campus → Block/Building → Floor → Room/Zone). **No real RPSIT building names are assumed in this design.**

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `parent_id` | `UUID` | FK → `locations.id`, nullable (self-referencing tree) |
| `code` | `VARCHAR(50)` | `UNIQUE`, `NOT NULL` |
| `name` | `VARCHAR(150)` | `NOT NULL` (e.g., placeholder: `<Building Name>`) |
| `location_type` | `VARCHAR(30)` | `NOT NULL` (`campus`, `building`, `floor`, `room`, `lab`, `restroom`, `outdoor`, `other`) |
| `full_path` | `TEXT` | `NOT NULL` (cached breadcrumb path maintained on write) |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Indexes:** `(parent_id, is_active)`, `location_type`, GIN trigram or B-tree on `full_path`.

---

### 3.6 `categories`
Issue categories mapped to departments so administrators can extend classifications without code edits.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `department_id` | `UUID` | FK → `departments.id`, `NOT NULL` |
| `code` | `VARCHAR(50)` | `UNIQUE`, `NOT NULL` |
| `name` | `VARCHAR(120)` | `NOT NULL` |
| `name_ta` | `VARCHAR(150)` | nullable (Tamil label) |
| `description` | `TEXT` | nullable |
| `default_priority` | `VARCHAR(20)` | `NOT NULL`, default `'medium'` (`low`, `medium`, `high`, `critical`) |
| `requires_resolution_evidence` | `BOOLEAN` | `NOT NULL`, default `false` |
| `ai_routing_keywords` | `TEXT[]` | nullable (optional hints provided to AI classification prompt) |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` |
| `display_order` | `SMALLINT` | `NOT NULL`, default `0` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Indexes:** `(department_id, is_active)`.

---

### 3.7 `tickets`
Central complaint and service request record.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `ticket_number` | `VARCHAR(32)` | `UNIQUE`, `NOT NULL` (e.g., `RPSIT-2026-000001`) |
| `reporter_id` | `UUID` | FK → `users.id`, `NOT NULL` |
| `department_id` | `UUID` | FK → `departments.id`, `NOT NULL` |
| `category_id` | `UUID` | FK → `categories.id`, `NOT NULL` |
| `location_id` | `UUID` | FK → `locations.id`, nullable (structured selection) |
| `location_detail` | `VARCHAR(255)` | nullable (free-text landmark / spot detail) |
| `sla_policy_id` | `UUID` | FK → `sla_policies.id`, nullable |
| `title` | `VARCHAR(200)` | `NOT NULL` |
| `description` | `TEXT` | `NOT NULL` |
| `input_language` | `VARCHAR(16)` | `NOT NULL`, default `'en'` (`en`, `ta`, `tanglish`) |
| `input_channel` | `VARCHAR(20)` | `NOT NULL`, default `'text'` (`text`, `voice`, `camera`, `mixed`) |
| `priority` | `VARCHAR(20)` | `NOT NULL`, CHECK (`low`, `medium`, `high`, `critical`) |
| `status` | `VARCHAR(30)` | `NOT NULL`, CHECK (`submitted`, `ai_classified`, `pending_assignment`, `assigned`, `in_progress`, `resolved`, `verified_closed`, `reopened`, `rejected`) |
| `current_assignee_id` | `UUID` | FK → `users.id`, nullable (denormalized active pointer synced atomically with `ticket_assignments`) |
| `ai_assisted` | `BOOLEAN` | `NOT NULL`, default `false` |
| `ai_confidence` | `NUMERIC(4,3)` | nullable (`0.000` to `1.000`) |
| `user_confirmed_ai` | `BOOLEAN` | `NOT NULL`, default `false` (must be `true` when `ai_assisted=true`) |
| `source_ai_log_id` | `UUID` | FK → `ai_analysis_logs.id`, nullable |
| `rejection_reason` | `TEXT` | nullable (CHECK: `status <> 'rejected' OR rejection_reason IS NOT NULL`) |
| `resolution_notes` | `TEXT` | nullable |
| `response_due_at` | `TIMESTAMPTZ` | nullable |
| `resolution_due_at` | `TIMESTAMPTZ` | nullable |
| `first_responded_at` | `TIMESTAMPTZ` | nullable |
| `resolved_at` | `TIMESTAMPTZ` | nullable |
| `closed_at` | `TIMESTAMPTZ` | nullable |
| `sla_status` | `VARCHAR(20)` | `NOT NULL`, default `'not_applicable'` (`not_applicable`, `on_track`, `at_risk`, `breached`, `met`) |
| `reopen_count` | `INTEGER` | `NOT NULL`, default `0`, CHECK (`reopen_count >= 0`) |
| `version` | `INTEGER` | `NOT NULL`, default `1` (optimistic concurrency lock for state updates) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Key Constraints:**
- `CHECK (NOT ai_assisted OR user_confirmed_ai)` — guarantees database-level enforcement of human-in-the-loop AI confirmation.
- `CHECK (status <> 'rejected' OR length(trim(COALESCE(rejection_reason, ''))) > 0)`.

**Key Indexes:**
- `(status, department_id, created_at DESC)` — primary triage & dashboard queues
- `(reporter_id, created_at DESC)` — student/faculty "My Tickets"
- `(current_assignee_id, status)` — technician work queue
- `(sla_status, resolution_due_at) WHERE status NOT IN ('resolved', 'verified_closed', 'rejected')` — partial index for SLA worker scans
- `(priority, status)`
- `(category_id, created_at DESC)`

---

### 3.8 `ticket_attachments`
Metadata for private S3-compatible object storage files (images, voice audio, resolution evidence).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `ticket_id` | `UUID` | FK → `tickets.id`, nullable (nullable only for temporary pre-submission draft media, linked on submit) |
| `ai_analysis_log_id` | `UUID` | FK → `ai_analysis_logs.id`, nullable |
| `uploaded_by` | `UUID` | FK → `users.id`, `NOT NULL` |
| `purpose` | `VARCHAR(30)` | `NOT NULL` (`issue_image`, `voice_audio`, `resolution_evidence`, `comment_attachment`) |
| `storage_bucket` | `VARCHAR(100)` | `NOT NULL` |
| `storage_key` | `TEXT` | `UNIQUE`, `NOT NULL` (opaque server-generated key, never user filename) |
| `original_filename` | `VARCHAR(255)` | `NOT NULL` (sanitized for display only) |
| `mime_type` | `VARCHAR(100)` | `NOT NULL` (verified via magic-byte sniffing, not just extension) |
| `size_bytes` | `BIGINT` | `NOT NULL`, CHECK (`size_bytes > 0`) |
| `sha256_checksum` | `CHAR(64)` | `NOT NULL` |
| `is_internal` | `BOOLEAN` | `NOT NULL`, default `false` (hides internal evidence if needed) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `expires_at` | `TIMESTAMPTZ` | nullable (set on unconfirmed draft uploads for automatic cleanup) |

**Indexes:** `(ticket_id, purpose)`, `(expires_at) WHERE ticket_id IS NULL`.

---

### 3.9 `ticket_assignments`
Immutable history of every assignment and reassignment. Only one active row (`is_active = true`) per ticket at a time.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `ticket_id` | `UUID` | FK → `tickets.id`, `NOT NULL` |
| `assignee_id` | `UUID` | FK → `users.id`, `NOT NULL` |
| `assigned_by` | `UUID` | FK → `users.id`, `NOT NULL` |
| `department_id` | `UUID` | FK → `departments.id`, `NOT NULL` |
| `assignment_reason` | `TEXT` | nullable (mandatory on reassignment) |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` |
| `assigned_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `unassigned_at` | `TIMESTAMPTZ` | nullable |

**Indexes:**
- Partial unique index: `UNIQUE(ticket_id) WHERE is_active = true`
- `(assignee_id, is_active, assigned_at DESC)`
- `(ticket_id, assigned_at DESC)`

---

### 3.10 `ticket_comments`
Chronological public replies and staff-only internal notes on tickets.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `ticket_id` | `UUID` | FK → `tickets.id`, `NOT NULL` |
| `author_id` | `UUID` | FK → `users.id`, `NOT NULL` |
| `body` | `TEXT` | `NOT NULL` |
| `is_internal` | `BOOLEAN` | `NOT NULL`, default `false` (strictly filtered server-side for reporters) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `edited_at` | `TIMESTAMPTZ` | nullable |

**Indexes:** `(ticket_id, created_at ASC)`, `(ticket_id, is_internal)`.

---

### 3.11 `ticket_status_history`
Append-only audit trail of every lifecycle transition.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `ticket_id` | `UUID` | FK → `tickets.id`, `NOT NULL` |
| `from_status` | `VARCHAR(30)` | nullable (initial `submitted` transition has `null`) |
| `to_status` | `VARCHAR(30)` | `NOT NULL` |
| `changed_by` | `UUID` | FK → `users.id`, nullable (`null` only for automated system transitions) |
| `reason` | `TEXT` | nullable (captures rejection, reopen, or override reason) |
| `metadata_json` | `JSONB` | nullable (non-PII context, e.g., AI confidence snapshot) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Indexes:** `(ticket_id, created_at ASC)`.

---

### 3.12 `sla_policies`
Configurable target response & resolution windows per department/category/priority.

> **Important:** No official RPSIT SLA timings are hardcoded or assumed. All durations stored here must be configured and formally approved by college administration prior to enforcement.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `name` | `VARCHAR(120)` | `NOT NULL` |
| `department_id` | `UUID` | FK → `departments.id`, nullable (`null` = campus-wide default) |
| `category_id` | `UUID` | FK → `categories.id`, nullable (`null` = department default) |
| `priority` | `VARCHAR(20)` | `NOT NULL` (`low`, `medium`, `high`, `critical`) |
| `response_target_minutes` | `INTEGER` | `NOT NULL`, CHECK (`response_target_minutes > 0`) |
| `resolution_target_minutes` | `INTEGER` | `NOT NULL`, CHECK (`resolution_target_minutes >= response_target_minutes`) |
| `warning_threshold_percent` | `SMALLINT` | `NOT NULL`, default `75`, CHECK (`warning_threshold_percent BETWEEN 1 AND 99`) |
| `business_hours_only` | `BOOLEAN` | `NOT NULL`, default `true` |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` |
| `effective_from` | `TIMESTAMPTZ` | nullable |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Index:** Unique active rule lookup across `(COALESCE(department_id, '00000000-...'), COALESCE(category_id, '00000000-...'), priority) WHERE is_active = true`.

---

### 3.13 `notifications`
In-app notification inbox and email delivery status tracking.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `recipient_id` | `UUID` | FK → `users.id`, `NOT NULL` |
| `ticket_id` | `UUID` | FK → `tickets.id`, nullable |
| `event_type` | `VARCHAR(50)` | `NOT NULL` (e.g., `ticket_assigned`, `status_changed`, `sla_breached`, `ticket_rejected`) |
| `title` | `VARCHAR(200)` | `NOT NULL` |
| `body` | `TEXT` | `NOT NULL` |
| `channel` | `VARCHAR(20)` | `NOT NULL` (`in_app`, `email`) |
| `delivery_status` | `VARCHAR(20)` | `NOT NULL`, default `'pending'` (`pending`, `sent`, `failed`, `skipped`) |
| `read_at` | `TIMESTAMPTZ` | nullable (used for `in_app`) |
| `sent_at` | `TIMESTAMPTZ` | nullable |
| `retry_count` | `SMALLINT` | `NOT NULL`, default `0` |
| `last_error` | `TEXT` | nullable (sanitized delivery error) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Indexes:** `(recipient_id, read_at, created_at DESC)` where `channel = 'in_app'`, `(delivery_status, created_at)` where `channel = 'email' AND delivery_status = 'pending'`.

---

### 3.14 `feedback`
Reporter verification rating and commentary collected after resolution/closure (one active feedback entry per ticket).

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `ticket_id` | `UUID` | `UNIQUE`, FK → `tickets.id`, `NOT NULL` |
| `submitted_by` | `UUID` | FK → `users.id`, `NOT NULL` |
| `rating` | `SMALLINT` | `NOT NULL`, CHECK (`rating BETWEEN 1 AND 5`) |
| `is_satisfied` | `BOOLEAN` | `NOT NULL` |
| `comment` | `TEXT` | nullable |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

---

### 3.15 `audit_logs`
Append-only security and governance audit trail.

| Column | Type | Constraints / Notes |
| --- | --- | --- |
| `id` | `UUID` | PK |
| `actor_id` | `UUID` | FK → `users.id`, nullable (system events) |
| `actor_role` | `VARCHAR(40)` | nullable (snapshot at event time) |
| `action` | `VARCHAR(80)` | `NOT NULL` (e.g., `auth.login.succeeded`, `ticket.rejected`, `user.provisioned`, `attachment.signed_url.issued`) |
| `entity_type` | `VARCHAR(50)` | `NOT NULL` |
| `entity_id` | `UUID` | nullable |
| `summary` | `TEXT` | `NOT NULL` |
| `changes_json` | `JSONB` | nullable (redacted before/after diff; **never** secrets/passwords/tokens) |
| `ip_address` | `INET` | nullable |
| `user_agent` | `VARCHAR(512)` | nullable |
| `request_id` | `VARCHAR(64)` | nullable (correlates with structured logs) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` |

**Indexes:** `(created_at DESC)`, `(actor_id, created_at DESC)`, `(entity_type, entity_id, created_at DESC)`, `(action, created_at DESC)`.

---

## 4. Supporting Normalization Tables

These 6 minimal supporting tables complete RBAC, session security, AI auditability, escalation tracking, and runtime configuration without duplicating core tables.

### 4.1 `role_permissions`
M:N join mapping `roles` → `permissions`.
- `role_id` (UUID, FK → `roles.id`, PK part)
- `permission_id` (UUID, FK → `permissions.id`, PK part)
- `created_at` (`TIMESTAMPTZ`)

### 4.2 `user_roles`
M:N join mapping `users` → `roles` with optional `department_id` scope (enables an HOD or Facility Manager to oversee specific department(s)).
- `id` (`UUID`, PK)
- `user_id` (`UUID`, FK → `users.id`, `NOT NULL`)
- `role_id` (`UUID`, FK → `roles.id`, `NOT NULL`)
- `department_id` (`UUID`, FK → `departments.id`, nullable — `NULL` means campus-wide or role-default scope)
- `assigned_by` (`UUID`, FK → `users.id`, nullable)
- `created_at` (`TIMESTAMPTZ`, `NOT NULL`)
- Unique constraint across `(user_id, role_id, COALESCE(department_id, '00000000-0000-0000-0000-000000000000'))`.

### 4.3 `user_sessions`
Server-side revocable refresh token session registry supporting rotation and theft detection.
- `id` (`UUID`, PK)
- `user_id` (`UUID`, FK → `users.id`, `NOT NULL`)
- `family_id` (`UUID`, `NOT NULL`) — invalidates entire token family on reuse detection
- `refresh_token_hash` (`CHAR(64)`, `UNIQUE`, `NOT NULL`) — SHA-256 hash of opaque/JWT refresh token
- `ip_address` (`INET`, nullable)
- `user_agent` (`VARCHAR(512)`, nullable)
- `expires_at` (`TIMESTAMPTZ`, `NOT NULL`)
- `revoked_at` (`TIMESTAMPTZ`, nullable)
- `replaced_by_id` (`UUID`, FK → `user_sessions.id`, nullable)
- `created_at` (`TIMESTAMPTZ`, `NOT NULL`)

### 4.4 `ai_analysis_logs`
Records every draft AI invocation (STT / Vision / Classification) for transparency, provider evaluation, cost monitoring, and user-override analysis.
- `id` (`UUID`, PK)
- `user_id` (`UUID`, FK → `users.id`, `NOT NULL`)
- `modality` (`VARCHAR(20)`, `NOT NULL`: `text`, `voice`, `vision`, `combined`)
- `provider_name` (`VARCHAR(60)`, `NOT NULL`)
- `model_name` (`VARCHAR(100)`, `NOT NULL`)
- `prompt_version` (`VARCHAR(30)`, nullable)
- `input_language` (`VARCHAR(16)`, nullable)
- `raw_transcript` (`TEXT`, nullable)
- `suggested_output_json` (`JSONB`, `NOT NULL`)
- `confidence` (`NUMERIC(4,3)`, nullable)
- `status` (`VARCHAR(20)`, `NOT NULL`: `succeeded`, `failed`, `timeout`)
- `latency_ms` (`INTEGER`, nullable)
- `user_accepted` (`BOOLEAN`, nullable — populated when ticket submitted)
- `user_edited_fields` (`TEXT[]`, nullable — tracks fields modified before confirmation)
- `created_at` (`TIMESTAMPTZ`, `NOT NULL`)

### 4.5 `escalation_events`
Tracks SLA warning and breach escalations idempotently.
- `id` (`UUID`, PK)
- `ticket_id` (`UUID`, FK → `tickets.id`, `NOT NULL`)
- `escalation_type` (`VARCHAR(30)`, `NOT NULL`: `response_warning`, `response_breach`, `resolution_warning`, `resolution_breach`, `manual`)
- `escalation_level` (`SMALLINT`, `NOT NULL`, default `1`)
- `notified_role` (`VARCHAR(40)`, nullable)
- `notified_user_id` (`UUID`, FK → `users.id`, nullable)
- `notes` (`TEXT`, nullable)
- `created_at` (`TIMESTAMPTZ`, `NOT NULL`)
- Unique constraint on `(ticket_id, escalation_type, escalation_level)` for automated events.

### 4.6 `system_settings`
Non-secret operational settings configurable by Principal / System Admin.
- `key` (`VARCHAR(80)`, PK — e.g., `uploads.max_image_mb`, `tickets.auto_close_days`, `ai.confidence_threshold`)
- `value_json` (`JSONB`, `NOT NULL`)
- `description` (`TEXT`, `NOT NULL`)
- `updated_by` (`UUID`, FK → `users.id`, nullable)
- `updated_at` (`TIMESTAMPTZ`, `NOT NULL`)

### 4.7 Implemented AI Pipeline Tables (Prompts 11–14)
- **`voice_sessions` & `voice_transcriptions`** (`0002_voice_processing.py`): Track consent-recorded temporary voice sessions, retention expiry (`expires_at`), STT provider metadata, detected language (`ta`/`en`/`mixed`/`tanglish`/`uncertain`), edited transcript, uncertain segments, and `confirmed_at`.
- **`image_analyses`** (`0003_vision_analysis.py`): Tracks private photo analysis metadata, Pillow-validated dimensions, `image_quality`, detected objects, visible issue, limitations, validated department/category suggestions, multimodal conflict merge JSON, and `user_confirmed_at`.
- **`complaint_classifications` & `classification_feedback`** (`0004_complaint_classification.py`): Tracks centralized multimodal classification history (`input_sources_json`, preserved `original_text`/`original_voice_transcript`/`original_vision_summary`), qualitative `confidence_level` (`high`, `medium`, `low`, `insufficient_information`), `safety_flag`, missing information & follow-up questions, contradictions, separate `suggested_*` vs human-confirmed `confirmed_*` fields, `correction_reason`, `reviewer_id`, `reviewed_at`, and feedback accuracy tracking.
- **Smart Routing Tables** (`0005_smart_routing.py`, bringing total schema to **35 tables**):
  - `technician_skills`: Verified skills per technician/department/optional category (`unique (user_id, department_id, skill_code)`).
  - `technician_availability`: Explicit availability (`available`, `busy`, `on_leave`, `off_shift`, `unknown` default), `shift_label`, `is_routing_eligible`, and optional `max_active_tickets` cap (`unique user_id`).
  - `routing_configurations`: Configurable `weights_json` and `auto_assign_enabled` (`false` by default).
  - `routing_recommendations`: Persisted department recommendation, `routing_status`, `exception_reason`, `algorithm_version`, `scoring_weights_json`, `requires_human_approval`, reviewer decision fields, and timestamps.
  - `routing_recommendation_candidates`: Per-technician ranked snapshot (`unique (recommendation_id, technician_id)`) storing eligibility, `score_points`, `score_breakdown_json`, `matched_skills_json`, `active_workload_count`, `max_active_tickets`, `availability_status`, `sla_urgency_flag`, `historical_resolved_count`, and `explanation_text`.
- **Intelligence, Asset Registry & Automation Tables** (`0006_intelligence_automation.py`, bringing total schema to **45 tables**):
  - `assets`: Optional configurable campus asset registry (no invented records).
  - `intelligence_settings`: Configurable detection thresholds, lookback windows, and opt-in scheduler interval.
  - `analysis_runs`: Execution log for each intelligence run (`records_analyzed`, `algorithm_version`, `summary_json`, `status`, `error_message`).
  - `complaint_patterns`: Deduplicated recurring complaint clusters (`unique pattern_key`) with supporting ticket references and review state.
  - `prediction_results`: Explainable statistical estimates (`data_sufficiency`, `risk_level`, `avg_interval_days`, `confidence_note`, `evidence_ticket_ids_json`).
  - `anomaly_alerts`: Baseline spike alerts (`unique alert_key`) with `observed_count`, `baseline_avg`, `threshold_multiplier`, and decision audit fields.
  - `duplicate_detection_results`: Non-destructive duplicate candidate pairs (`unique pair_key`) preserving both original tickets.
  - `maintenance_recommendations`: Human-reviewed preventive maintenance recommendations (`unique rec_key`) with optional `converted_ticket_id`.
  - `automation_rules` & `automation_executions`: Allowlisted low-risk workflow rules and idempotent execution log (`unique idempotency_key`, `attempt_count`, `result_json`, `error_message`).
- **Real-Time Notifications & Communications Tables** (`0007_realtime_notifications.py`, bringing total schema to **49 tables**):
  - Extends `notifications` (`category`, `action_url`, `idempotency_key`, `delivered_at`, `next_retry_at`, `archived_at`) and `announcements` (`department_id`, `priority`, `publication_status`, `starts_at`).
  - `notification_preferences`: Per-user channel (`in_app_enabled`, `email_enabled`, `push_enabled`) and category toggles + `digest_frequency`.
  - `push_subscriptions`: Multi-device Web Push endpoints (`unique (user_id, endpoint_hash)`), VAPID keys, and failure tracking.
  - `notification_templates`: Bilingual (`en`/`ta`) channel templates (`unique (template_key, channel, locale)`) with `allowed_variables_json`.
  - `notification_delivery_attempts`: Immutable per-attempt delivery log for queued email and push notifications.
- **Advanced Analytics & Reporting Tables** (`0008_analytics_and_reports.py`, bringing total schema to **52 tables**):
  - `report_schedules`: Configurable daily/weekly/monthly report schedules with `department_scope_id`, filters JSON, and `next_run_at`.
  - `generated_reports`: Metadata, applied filters, summary JSON, metric definitions, SHA-256 checksum, private `storage_key`, and expiry for CSV/XLSX/PDF exports.
  - `report_generation_jobs`: Idempotent execution log (`unique idempotency_key`) linking scheduled runs to generated reports or errors.

---

## 5. Seed Strategy (Migrations Only — No Fake College Data)

Safe, repeatable bootstrap seeds executed separately from real campus onboarding:
1. **Roles (7):** `principal`, `system_admin`, `hod`, `facility_manager`, `technician`, `student`, `faculty_staff`.
2. **Permissions:** Canonical permission keys mapped to the 7 roles via `role_permissions`.
3. **Initial 6 Service Departments:** `Water & Sanitation`, `IT & Network`, `Classroom Maintenance`, `Housekeeping`, `Electrical`, `Civil & Infrastructure` (no invented HOD names or emails).
4. **No Fake Users / Buildings / SLA Timings:**
   - Initial Principal/System Admin account is created via a one-time secure CLI bootstrap command reading env/prompt input (never hardcoded credentials).
   - Locations, categories, and approved SLA policies are entered via the Admin UI or approved institutional CSV import.
