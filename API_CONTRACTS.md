# RPSIT CONNECT — API Contracts

**Document Version:** 1.1 (Updated for Prompt 10 Backend Implementation)  
**Base URL:** `/api/v1`  
**Protocol:** REST over HTTPS (JSON; `multipart/form-data` only for direct media uploads)  
**Specification Source:** FastAPI OpenAPI 3.1 schema (auto-generated from Pydantic v2 DTOs)

---

## 1. General Conventions

- **Versioning:** Path-prefixed (`/api/v1`). Breaking changes require a new version prefix (`/api/v2`).
- **Naming:**
  - Resource paths: lowercase plural `kebab-case` (e.g., `/sla-policies`, `/audit-logs`, `/ticket-assignments`).
  - JSON fields & query params: `snake_case` consistently across backend and TypeScript API types.
  - IDs: UUID strings.
  - Timestamps: ISO-8601 UTC (`2026-12-28T10:30:00Z`).
- **Correlation:** Clients may send `X-Request-ID`; server echoes or generates a UUID `X-Request-ID` on every response and includes it in error payloads and structured logs.
- **Content Security:** Responses never include secrets, `password_hash`, refresh token hashes, raw internal storage keys, or raw stack traces.
- **Optimistic Concurrency:** Ticket state transitions and metadata updates accept `expected_version` (matching `tickets.version`) and return `409 Conflict` on stale writes.

---

## 2. Authentication & Session Protocol

- **Browser/PWA Auth:**
  - `POST /api/v1/auth/login` sets two `HttpOnly`, `Secure`, `SameSite=Lax` cookies:
    - `rpsit_access_token` — short-lived signed JWT (default 15 min)
    - `rpsit_refresh_token` — opaque/signed rotating refresh token tied to `user_sessions` (default 7 days, restricted path `/api/v1/auth`)
  - Server also sets a readable CSRF cookie (`rpsit_csrf_token`, `SameSite=Lax`) required in the `X-CSRF-Token` header for all state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- **First-Login Password Enforcement:**
  - When `user.must_change_password = true`, backend denies all application endpoints with `403` (`PASSWORD_CHANGE_REQUIRED`) except `/api/v1/auth/me`, `/api/v1/auth/change-password`, and `/api/v1/auth/logout`.
- **RBAC Enforcement:** Every endpoint declares required permission keys and resource scope dependencies on the backend.

---

## 3. Standard Response Envelopes

### 3.1 Single Resource Response (`200`, `201`)

```json
{
  "data": {
    "id": "b7c2d6e4-...",
    "ticket_number": "RPSIT-2026-000123",
    "status": "pending_assignment"
  },
  "meta": {
    "request_id": "9f1a3c2b-..."
  }
}
```

### 3.2 Paginated Collection Response (`200`)

```json
{
  "data": [
    { "id": "...", "ticket_number": "RPSIT-2026-000123" }
  ],
  "pagination": {
    "page": 1,
    "page_size": 20,
    "total_items": 84,
    "total_pages": 5,
    "has_next": true,
    "has_prev": false
  },
  "meta": {
    "request_id": "9f1a3c2b-..."
  }
}
```

**Standard List Query Parameters:**
- `page` (default `1`, min `1`)
- `page_size` (default `20`, min `1`, max `100`)
- `sort` (allowlisted field with optional `-` prefix, e.g., `-created_at`, `priority`)
- `search` (sanitized parameterized text query)

### 3.3 Standard Error Response (`4xx`, `5xx`)

```json
{
  "error": {
    "code": "INVALID_STATUS_TRANSITION",
    "message": "Cannot transition ticket from 'submitted' directly to 'verified_closed'.",
    "details": [
      {
        "field": "to_status",
        "reason": "Transition not permitted for current ticket status."
      }
    ],
    "request_id": "9f1a3c2b-..."
  }
}
```

### 3.4 Canonical Error Codes

| HTTP Status | `error.code` | Meaning |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | Malformed request or failed validation rules |
| `400` | `UNSUPPORTED_FILE_TYPE` | Uploaded file MIME/magic bytes not allowed |
| `401` | `AUTHENTICATION_REQUIRED` | Missing, expired, or invalid access token |
| `401` | `INVALID_CREDENTIALS` | Wrong email/ID or password |
| `403` | `PERMISSION_DENIED` | Valid session, insufficient RBAC permission or scope |
| `403` | `PASSWORD_CHANGE_REQUIRED` | First-login temporary password must be updated |
| `403` | `CSRF_INVALID` | Missing or mismatched `X-CSRF-Token` |
| `403` | `ACCOUNT_LOCKED` | Temporary lockout after repeated failed logins |
| `404` | `RESOURCE_NOT_FOUND` | Entity does not exist or caller lacks visibility scope |
| `409` | `VERSION_CONFLICT` | Optimistic concurrency mismatch (`expected_version`) |
| `409` | `INVALID_STATUS_TRANSITION` | Lifecycle transition violates ticket state machine |
| `409` | `DUPLICATE_RESOURCE` | Unique constraint violation (email, code, etc.) |
| `413` | `FILE_TOO_LARGE` | Uploaded file exceeds configured size limit |
| `422` | `AI_CONFIRMATION_REQUIRED` | Ticket submission attempted with `ai_assisted=true` and `user_confirmed_ai=false` |
| `422` | `REASON_REQUIRED` | Mandatory reason missing for rejection, reopen, or reassignment |
| `429` | `RATE_LIMITED` | Too many requests; includes `Retry-After` header |
| `422` | `CONSENT_REQUIRED` | Explicit voice recording/processing consent was not granted |
| `422` | `AUDIO_TOO_LONG` | Uploaded audio exceeds configured `SPEECH_MAX_DURATION_SECONDS` |
| `422` | `TRANSCRIPTION_EMPTY` | Speech provider detected no recognizable words in the audio |
| `502` / `503` | `AI_PROVIDER_UNAVAILABLE` | Configured AI provider failed or returned an error (manual fallback allowed) |
| `503` | `AI_PROVIDER_UNCONFIGURED` | AI provider/API credentials are not configured yet |
| `502` | `VISION_INVALID_RESPONSE` | Vision AI provider returned malformed/non-JSON output |
| `502` | `CLASSIFIER_INVALID_RESPONSE` | AI classification provider returned malformed/non-JSON output |
| `504` | `AI_PROVIDER_TIMEOUT` | AI provider timed out (preserved media supports retry) |
| `500` | `INTERNAL_ERROR` | Unexpected server error (sanitized message + `request_id`) |

---

## 4. Endpoint Catalog (Implemented & Planned)

### 4.1 Health & System Metadata
| Method | Endpoint | Auth | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/health/live` | Public | Implemented | Liveness probe (process running) |
| `GET` | `/health/ready` | Public | Implemented | Readiness probe (database reachable) |
| `GET` | `/api/v1/meta/public-config` | Public | Planned | Non-secret UI config (supported languages, upload limits, AI enabled flags) |

### 4.2 Authentication (`/api/v1/auth`)
| Method | Endpoint | Auth | Status | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Implemented | Authenticate user, issue HttpOnly session cookies + CSRF token |
| `POST` | `/api/v1/auth/refresh` | Refresh cookie | Implemented | Rotate refresh token & issue new access token (with family reuse detection) |
| `POST` | `/api/v1/auth/logout` | Authenticated | Implemented | Revoke current session family and clear cookies |
| `POST` | `/api/v1/auth/logout-all` | Authenticated | Implemented | Revoke all active sessions for current user |
| `GET` | `/api/v1/auth/me` | Authenticated | Implemented | Return current user profile, roles, department scopes, and permissions |
| `POST` | `/api/v1/auth/change-password` | Authenticated | Implemented | Change password (supports forced first-login change) |
| `POST` | `/api/v1/auth/register/student` | Public (rate-limited) | Implemented | Record student account verification request (starts inactive until admin activation) |
| `POST` | `/api/v1/auth/forgot-password` | Public (rate-limited) | Implemented | Initiate password reset flow (generic response prevents enumeration) |
| `POST` | `/api/v1/auth/reset-password` | Public (rate-limited) | Implemented | Complete password reset with single-use token |
| `GET` | `/api/v1/auth/invitations/validate` | Public | Implemented | Validate staff invitation token and return masked email/role preview |
| `POST` | `/api/v1/auth/invitations/accept` | Public (rate-limited) | Implemented | Verify temporary password, activate invited staff account, set password |
| `GET` | `/api/v1/auth/sessions` | Authenticated | Implemented | List current user's active sessions |
| `DELETE` | `/api/v1/auth/sessions/{session_id}` | Authenticated | Implemented | Revoke a specific session owned by the current user |
| `POST` | `/api/v1/auth/mfa/verify` | Pending MFA | Pending (MFA module) | Complete MFA challenge when MFA provider is configured |

### 4.3 Self-Service Portal Profiles, Users & RBAC
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` / `PATCH` | `/api/v1/students/me/profile` | Authenticated | Implemented | Read/update permitted student profile fields (`phone`, `preferred_language`) |
| `GET` | `/api/v1/students/me/dashboard-stats` | Authenticated | Implemented | Student complaint statistics |
| `GET` / `PATCH` | `/api/v1/staff/me/profile` | Authenticated | Implemented | Read/update permitted faculty/staff profile fields |
| `GET` | `/api/v1/staff/me/dashboard-stats` | Authenticated | Implemented | Faculty/staff request statistics |
| `GET` / `PATCH` | `/api/v1/technicians/me/profile` | Authenticated | Implemented | Read/update permitted technician profile fields |
| `GET` | `/api/v1/technicians/me/dashboard-stats` | Authenticated | Implemented | Technician assigned/overdue statistics |
| `GET` | `/api/v1/admin/me/profile` | Authenticated | Implemented | Administrative profile & recent self audit activity |
| `GET` | `/api/v1/users` | `users:read:all` or dept-scoped technician list | Implemented | Filter/search users |
| `POST` | `/api/v1/users/invitations` | `users:create` | Implemented | Create staff/faculty/technician/admin invitation (Principal-only for Principal role) |
| `PATCH` | `/api/v1/users/{user_id}` | `users:update` | Implemented | Activate/deactivate account (Principal protected) |
| `PUT` | `/api/v1/users/{user_id}/roles` | `roles:assign` | Implemented | Update role + department scope assignments (Principal protected) |
| `POST` | `/api/v1/users/{user_id}/reset-temp-password` | `users:reset_password` | Implemented | Require password change on next login (Principal protected) |
| `GET` | `/api/v1/roles` | `roles:read` | Implemented | List roles and mapped permissions |
| `GET` | `/api/v1/permissions` | `roles:read` | Implemented | List canonical permission keys |
| `PATCH` | `/api/v1/roles/{role_id}/permissions` | `roles:manage` | Implemented | Update non-Principal role permissions (audit logged) |

### 4.4 Master Data (`/api/v1/departments`, `/api/v1/categories`, `/api/v1/locations`, `/api/v1/sla-policies`)
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/departments` | Authenticated | Implemented | List departments (`include_inactive=true` supported) |
| `POST` | `/api/v1/departments` | `departments:manage` | Implemented | Create new department |
| `PATCH` | `/api/v1/departments/{department_id}` | `departments:manage` | Implemented | Update/deactivate department or assign head |
| `GET` | `/api/v1/categories` | Authenticated | Implemented | List categories (filter by `department_id`) |
| `POST` | `/api/v1/categories` | `categories:manage` | Implemented | Create new issue category |
| `PATCH` | `/api/v1/categories/{category_id}` | `categories:manage` | Implemented | Update/deactivate category |
| `GET` | `/api/v1/locations` | Authenticated | Implemented | List hierarchical locations (`parent_id`, `location_type`, `search`) |
| `POST` | `/api/v1/locations` | `locations:manage` | Implemented | Create campus location node |
| `PATCH` | `/api/v1/locations/{location_id}` | `locations:manage` | Implemented | Update/deactivate location |
| `GET` | `/api/v1/sla-policies` | `sla:read` | Implemented | List SLA policies |
| `POST` | `/api/v1/sla-policies` | `sla:manage` | Implemented | Create SLA policy |
| `PATCH` | `/api/v1/sla-policies/{policy_id}` | `sla:manage` | Implemented | Update/deactivate SLA policy |

### 4.5 AI Draft Intake (`/api/v1/ai/draft/*`) — **Deferred to AI Module Prompt (Never Silently Submits)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/ai/draft/media` | `tickets:create` | Planned | Upload temporary draft image or voice audio (`multipart/form-data`); returns `attachment_id` |
| `POST` | `/api/v1/ai/draft/transcribe` | `tickets:create` | Planned | Run configured STT provider on draft audio (Tamil/English/Tanglish); returns transcript + confidence |
| `POST` | `/api/v1/ai/draft/analyze-image` | `tickets:create` | Planned | Run configured Vision AI provider on draft image; returns issue cues + confidence |
| `POST` | `/api/v1/ai/draft/classify` | `tickets:create` | Planned | Combine text, transcript, and/or vision summary into editable structured suggestion |

> **Critical Contract:** Every AI draft response includes `"requires_user_confirmation": true`. The backend rejects `POST /api/v1/tickets` with `422 AI_CONFIRMATION_REQUIRED` when `ai_assisted=true` and `user_confirmed_ai=false`.

### 4.5.1 Voice Complaint Processing (`/api/v1/voice`) — **Implemented (Prompt 11, Draft-Only)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/voice/config` | `tickets:create` | Implemented | Return non-secret STT capabilities, max size/duration, retention window, and consent notice |
| `POST` | `/api/v1/voice/sessions` | `tickets:create` | Implemented | Create consent-recorded temporary voice session and purge expired unattached drafts |
| `POST` | `/api/v1/voice/transcriptions` | `tickets:create` | Implemented | Validate magic bytes/limits, store audio privately, run configured STT + extraction (`multipart/form-data`) |
| `GET` | `/api/v1/voice/transcriptions/{transcription_id}` | Owner or ticket access | Implemented | Retrieve transcription status, confidence metadata, and extracted suggestions |
| `POST` | `/api/v1/voice/transcriptions/{transcription_id}/retry` | `tickets:create` (owner) | Implemented | Reprocess preserved audio with optional updated language hint (max 3 retries) |
| `POST` | `/api/v1/voice/transcriptions/{transcription_id}/confirm` | `tickets:create` (owner) | Implemented | Save edited transcript and `confirmed_at` timestamp (never auto-submits ticket) |
| `DELETE` | `/api/v1/voice/sessions/{session_id}` | Owner | Implemented | Delete unsubmitted voice session and purge stored raw audio bytes immediately |

### 4.5.2 Vision Image Analysis (`/api/v1/vision`) — **Implemented (Prompt 12, Draft-Only)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/vision/config` | `tickets:create` | Implemented | Return non-secret vision capabilities, allowed formats, size/dimension limits, retention window, and consent notice |
| `POST` | `/api/v1/vision/analyze` | `tickets:create` | Implemented | Validate magic bytes + Pillow integrity/dimensions, store privately, analyze via configured multimodal vision provider, optionally merge/check conflict with `voice_transcription_id` |
| `GET` | `/api/v1/vision/analysis/{analysis_id}` | Owner or ticket access | Implemented | Retrieve structured vision analysis result, limitations, and multimodal conflict check |
| `POST` | `/api/v1/vision/analysis/{analysis_id}/retry` | `tickets:create` (owner) | Implemented | Re-analyze preserved private image (max 3 retries) |
| `POST` | `/api/v1/vision/analysis/{analysis_id}/confirm` | `tickets:create` (owner) | Implemented | Confirm edited visual description and active department/category suggestions (`user_confirmed_at`) |
| `DELETE` | `/api/v1/vision/analysis/{analysis_id}` | Owner (unlinked only) | Implemented | Delete unsubmitted image analysis and purge stored raw image bytes immediately |

### 4.5.3 Centralized AI Complaint Classification (`/api/v1/ai/classify-complaint`, `/api/v1/admin/ai/*`) — **Implemented (Prompt 13, Draft-Only)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/ai/classifier/config` | `tickets:create` | Implemented | Non-secret classifier configuration, supported languages, and qualitative confidence levels |
| `POST` | `/api/v1/ai/classify-complaint` | `tickets:create` | Implemented | Fuse text, optional `voice_transcription_id`, and `vision_analysis_ids` through centralized multilingual LLM classifier; validates against active DB hierarchy |
| `GET` | `/api/v1/ai/classifications/{classification_id}` | Owner / ticket access / admin | Implemented | Retrieve classification record, uncertainties, contradictions, and review status |
| `POST` | `/api/v1/ai/classifications/{classification_id}/review` | Owner / dept lead / admin | Implemented | Review or override classification (mandatory `correction_reason` on admin overrides; audit logged) |
| `POST` | `/api/v1/ai/classifications/{classification_id}/confirm` | `tickets:create` (owner) | Implemented | Confirm edited/accepted classification draft (`reviewed_at`) prior to ticket submission |
| `POST` | `/api/v1/ai/classifications/{classification_id}/feedback` | Owner / lead / admin | Implemented | Submit accuracy feedback (`was_accurate`, `error_type`, `comment`) |
| `GET` | `/api/v1/admin/ai/classification-metrics` | `analytics:read:all` / `department` | Implemented | Scoped metrics (totals, manual-required, safety flags, confidence breakdown, overrides, accuracy feedback) |

### 4.6 Tickets, Attachments, Delay Reports & Escalations (`/api/v1/tickets`, `/api/v1/escalations`)
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/tickets` | Scoped `tickets:read:*` | Implemented | List tickets with filters (`scope`, `status`, `department_id`, `category_id`, `priority`, `sla_status`, `unassigned_only`, `date_from`, `date_to`, `search`) |
| `POST` | `/api/v1/tickets` | `tickets:create` | Implemented | Confirm & submit ticket (validates `user_confirmed_ai=true` if `ai_assisted=true`) |
| `GET` | `/api/v1/tickets/{ticket_id}` | Scoped `tickets:read:*` | Implemented | Full ticket detail (strips internal attachments/comments for unauthorized callers) |
| `PATCH` | `/api/v1/tickets/{ticket_id}` | `tickets:update:*` | Implemented | Controlled updates with optimistic `expected_version` |
| `POST` | `/api/v1/tickets/{ticket_id}/assign` | `tickets:assign:*` | Implemented | Assign or reassign ticket to technician (`assignee_id`, `reason`, `expected_version`) |
| `POST` | `/api/v1/tickets/{ticket_id}/transition` | Scoped per target status | Implemented | Execute validated state transition (`to_status`, `reason`, `resolution_notes`, `expected_version`) |
| `GET` | `/api/v1/tickets/{ticket_id}/history` | Scoped `tickets:read:*` | Implemented | Fetch chronological `ticket_status_history` events |
| `GET` | `/api/v1/tickets/{ticket_id}/comments` | Scoped `tickets:read:*` | Implemented | List comments (`is_internal=true` strictly omitted unless caller holds `comments:internal`) |
| `POST` | `/api/v1/tickets/{ticket_id}/comments` | Scoped `comments:create` | Implemented | Post public comment or internal staff note |
| `POST` | `/api/v1/tickets/{ticket_id}/attachments` | Scoped `attachments:upload` | Implemented | Upload validated attachment (`multipart/form-data`, magic-byte inspected) |
| `GET` | `/api/v1/tickets/{ticket_id}/attachments/{attachment_id}/access-url` | Scoped `attachments:read` | Implemented | Issue short-lived HMAC-signed download path |
| `GET` | `/api/v1/files/download` | Signed token | Implemented | Download private attachment via verified HMAC signature + expiry |
| `POST` | `/api/v1/tickets/{ticket_id}/feedback` | Reporter only | Implemented | Submit single-use verification rating (1–5), `is_satisfied`, and optional comment |
| `POST` | `/api/v1/tickets/{ticket_id}/delay-report` | Assigned technician | Implemented | Record internal technician delay report (`delay_reason`, materials, next action) |
| `POST` | `/api/v1/tickets/{ticket_id}/escalate` | `tickets:escalate:assigned` | Implemented | Submit manual escalation request for assigned ticket |
| `GET` | `/api/v1/escalations` | `tickets:read:all` / `department` | Implemented | List scoped escalations |
| `POST` | `/api/v1/escalations/{escalation_id}/decision` | `tickets:assign:all` / `department` | Implemented | Record administrative decision on an escalation |

### 4.6.1 Smart Routing & Technician Assignment (`/api/v1/routing/*`) — **Implemented (Prompt 14)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/routing/recommend` | `tickets:assign:all` / `department` | Implemented | Generate explainable department & technician recommendation (uses Prompt 13 classification or active category fallback) |
| `GET` | `/api/v1/routing/recommendations` | `tickets:assign:all` / `department` | Implemented | Paginated, dept-scoped recommendations (`routing_status`, `department_id`) |
| `GET` | `/api/v1/routing/recommendations/{rec_id}` | `tickets:assign:all` / `department` | Implemented | Fetch recommendation detail with ranked & excluded candidates and score breakdowns |
| `POST` | `/api/v1/routing/recommendations/{rec_id}/confirm-department` | `tickets:assign:all` / `department` | Implemented | Confirm or change department and recompute ranked technician candidates |
| `POST` | `/api/v1/routing/recommendations/{rec_id}/assign` | `tickets:assign:all` / `department` | Implemented | Atomic assignment with optimistic `expected_version` (`409 VERSION_CONFLICT`) and duplicate finalization guard (`409 DUPLICATE_RESOURCE`) |
| `POST` | `/api/v1/routing/recommendations/{rec_id}/override` | `tickets:assign:all` / `department` | Implemented | Override recommended dept/technician (mandatory `reason` ≥ 5 chars; dept-scoped technicians enforced) |
| `POST` | `/api/v1/routing/recommendations/{rec_id}/reject` | `tickets:assign:all` / `department` | Implemented | Reject recommendation (mandatory `reason` ≥ 5 chars; audit logged) |
| `GET` | `/api/v1/routing/unassigned` | `tickets:assign:all` / `department` | Implemented | Dept-scoped unassigned/exception ticket queue with latest routing status |
| `GET` | `/api/v1/routing/technicians/{technician_id}/workload` | `tickets:assign:all` / `department` | Implemented | Real open/in-progress/overdue/resolved counts + recorded availability & cap |
| `GET` | `/api/v1/routing/metrics` | `tickets:assign:all` / `department` | Implemented | Dept-scoped recommendation status, exception, and unassigned ticket counts |
| `GET` / `PATCH` | `/api/v1/routing/config` | `settings:manage` | Implemented | Read/update configurable scoring weights and `auto_assign_enabled` policy |
| `GET` | `/api/v1/routing/technicians/{technician_id}/skills` | `tickets:assign:all` / `department` | Implemented | List verified active skills (dept-scoped) |
| `POST` | `/api/v1/routing/technicians/{technician_id}/skills` | `users:update` | Implemented | Add/update verified skill (validates `category_id` belongs to `department_id`) |
| `PUT` | `/api/v1/routing/technicians/{technician_id}/availability` | `users:update` | Implemented | Record verified availability (`available`, `busy`, `on_leave`, `off_shift`, `unknown`), shift, eligibility & cap |

### 4.6.2 AI Intelligence, Assets & Workflow Automation (`/api/v1/intelligence/*`, `/api/v1/assets`, `/api/v1/automation/*`) — **Implemented (Prompt 16)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/intelligence/overview` | `analytics:read:all` / `department` | Implemented | Dept-scoped KPI overview across patterns, anomalies, duplicates, predictions, SLA & automation |
| `POST` / `GET` | `/api/v1/intelligence/runs` | `settings:manage` (run) / `analytics:read:*` (list) | Implemented | Trigger or inspect recorded `AnalysisRun` history |
| `GET` / `PATCH` | `/api/v1/intelligence/config` | `settings:manage` | Implemented | Configure thresholds, lookback windows, and opt-in scheduler interval |
| `GET` / `POST` | `/api/v1/intelligence/complaint-patterns` & `/{id}/review` | Scoped analytics / reviewer | Implemented | List recurring complaint patterns and mark `reviewed`/`dismissed` |
| `GET` | `/api/v1/intelligence/location-insights` | `analytics:read:all` / `department` | Implemented | Verified-location hotspot counts with `insufficient_data` guard |
| `GET` | `/api/v1/intelligence/predictive-maintenance` | `analytics:read:all` / `department` | Implemented | Statistical risk estimates and explicit insufficient-data notices |
| `GET` / `POST` | `/api/v1/intelligence/anomalies` & `/{id}/decision` | Scoped analytics / reviewer | Implemented | Baseline spike alerts; acknowledge/dismiss requires mandatory reason (≥ 5 chars) |
| `GET` / `POST` | `/api/v1/intelligence/duplicate-detections` & `/{id}/decision` | Scoped analytics / reviewer | Implemented | Non-destructive similar-ticket review (`confirmed_related`/`marked_unrelated`) |
| `GET` | `/api/v1/intelligence/sla-insights` | `analytics:read:all` / `department` | Implemented | Configured SLA vs `not_configured` counts, approaching/breached & dept compliance |
| `GET` / `POST` | `/api/v1/intelligence/recommendations` & `/{id}/approve` / `/reject` | Scoped analytics / reviewer | Implemented | Preventive maintenance review; approve can convert to a real ticket; reject requires reason |
| `GET` / `POST` / `PATCH` | `/api/v1/assets` & `/{id}` | Scoped analytics / `settings:manage` | Implemented | Optional configurable asset registry (zero invented records) |
| `GET` / `POST` / `PATCH` | `/api/v1/automation/rules` & `/{id}` | `settings:manage` / `analytics:read:all` | Implemented | Manage allowlisted low-risk workflow rules |
| `POST` | `/api/v1/automation/rules/{id}/execute` | `settings:manage` | Implemented | Idempotent rule execution with bounded retries & loop guard |
| `GET` | `/api/v1/automation/executions` | `settings:manage` / `analytics:read:all` | Implemented | Paginated automation execution history |

### 4.7 Notifications & Announcements (`/api/v1/notifications`, `/api/v1/ws/notifications`, `/api/v1/announcements`) — **Enhanced (Prompt 17)**
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `WS` | `/api/v1/ws/notifications` | Authenticated JWT cookie/token | Implemented | Real-time per-user WebSocket notification stream with `ping`/`pong` heartbeat |
| `GET` | `/api/v1/notifications` | Authenticated (self) | Implemented | Paginated inbox filtered by `unread_only` & `category` (`complaints`, `assignments`, `sla`, `intelligence`, `announcements`) |
| `GET` | `/api/v1/notifications/unread-count` | Authenticated (self) | Implemented | Unread badge count (excludes archived) |
| `PATCH` / `POST` | `/api/v1/notifications/{notification_id}/read` | Authenticated (self) | Implemented | Mark notification read |
| `PATCH` / `POST` | `/api/v1/notifications/read-all` | Authenticated (self) | Implemented | Mark all notifications read |
| `DELETE` | `/api/v1/notifications/{notification_id}` | Authenticated (self) | Implemented | Soft-archive notification for owner |
| `GET` / `PATCH` | `/api/v1/notifications/preferences` | Authenticated (self) | Implemented | Read/update channel, category & digest frequency preferences |
| `GET` / `POST` | `/api/v1/notifications/push/config`, `/subscribe`, `/unsubscribe` | Authenticated (self) | Implemented | VAPID readiness check & multi-device push subscription management |
| `GET` / `POST` | `/api/v1/notifications/admin/analytics`, `/failed`, `/retry/{id}`, `/process-queue` | `announcements:manage` | Implemented | Delivery analytics, failed queue, manual retry & queue processor |
| `GET` / `PATCH` | `/api/v1/notifications/admin/templates` & `/{template_id}` | `announcements:manage` | Implemented | List/update bilingual notification templates |
| `GET` / `POST` | `/api/v1/announcements` | Authenticated (read) / `announcements:manage` (create) | Implemented | Role/department-scoped visible announcements & audited publication |

### 4.8 Analytics, Governance, Audit & Admin Settings
| Method | Endpoint | Permission | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/api/v1/analytics/overview` | Scoped `analytics:read:*` | Implemented | KPI summary cards (open, in-progress, resolved, overdue, avg resolution hours, SLA compliance, feedback rating) |
| `GET` | `/api/v1/analytics/departments` | Scoped `analytics:read:*` | Implemented | Department complaint breakdown |
| `GET` | `/api/v1/analytics/status-breakdown` | Scoped `analytics:read:*` | Implemented | Complaint status breakdown |
| `GET` | `/api/v1/analytics/trends` | Scoped `analytics:read:*` | Implemented | Monthly submitted vs resolved trends |
| `GET` | `/api/v1/analytics/technicians` | Scoped `analytics:read:*` | Implemented | Technician active workload & overdue summary |
| `GET` | `/api/v1/analytics/export` | `analytics:export` | Implemented | Export scoped CSV report (sanitized against CSV formula injection) |
| `GET` | `/api/v1/analytics/executive-overview` | Scoped `analytics:read:*` | Implemented | Executive KPIs (counts, avg/median resolution, resolution/reopen rates, SLA, feedback) with metric definitions |
| `GET` | `/api/v1/analytics/complaints/trends` | Scoped `analytics:read:*` | Implemented | `daily`/`weekly`/`monthly`/`quarterly`/`yearly` submitted/resolved/reopened trends |
| `GET` | `/api/v1/analytics/complaints/distribution` | Scoped `analytics:read:*` | Implemented | Breakdowns by department, category, subcategory, priority & status |
| `GET` | `/api/v1/analytics/departments/performance`, `/technicians/workload`, `/locations/performance`, `/sla/performance`, `/feedback`, `/intelligence`, `/notifications` | Scoped `analytics:read:*` | Implemented | Detailed operational & BI analytics endpoints |
| `POST` / `GET` | `/api/v1/reports/generate`, `/reports`, `/reports/{id}`, `/reports/{id}/download` | `analytics:export` / scoped | Implemented | Preview or generate & download private CSV, XLSX, and PDF reports (audit logged) |
| `GET` / `POST` / `PATCH` | `/api/v1/reports/schedules`, `/{id}`, `/{id}/run` | `analytics:export` / scoped | Implemented | Manage & execute idempotent scheduled reports |
| `GET` | `/api/v1/audit-logs` | `audit_logs:read:all` | Implemented | Read-only filterable append-only audit log viewer |
| `GET` / `POST` | `/api/v1/admin/announcements` | `announcements:manage` | Implemented | List and publish campus service announcements |
| `GET` | `/api/v1/admin/notifications/delivery-log` | `announcements:manage` | Implemented | View notification delivery status log |
| `GET` / `PATCH` | `/api/v1/admin/settings` | `settings:manage` | Implemented | Read/update non-secret operational settings (audit logged) |

---

## 5. Key Request/Response Example — Confirm & Submit AI-Assisted Ticket

`POST /api/v1/tickets`

```json
{
  "title": "Water dispenser leaking near corridor",
  "description": "Continuous leakage observed from the outlet valve; floor is wet.",
  "department_id": "2c8d0a1f-...",
  "category_id": "9a14e2b3-...",
  "location_id": "4d3e2f1a-...",
  "location_detail": "Beside staircase (user-provided description)",
  "priority": "high",
  "input_language": "tanglish",
  "input_channel": "mixed",
  "ai_assisted": true,
  "user_confirmed_ai": true,
  "source_ai_log_id": "7b8f9c0d-...",
  "draft_attachment_ids": ["1f2e3d4c-...", "5a6b7c8d-..."]
}
```

If `ai_assisted` is `true` and `user_confirmed_ai` is `false`, the API rejects with `422 Unprocessable Entity` (`AI_CONFIRMATION_REQUIRED`).
