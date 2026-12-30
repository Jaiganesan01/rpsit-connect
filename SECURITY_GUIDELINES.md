# RPSIT CONNECT — Security Guidelines

**Document Version:** 1.0 (Prompt 01 Baseline)  
**Security Posture:** Defense-in-Depth, Least Privilege, Backend-Enforced Access Control

---

## 1. Non-Negotiable Security Principles

1. **Backend-Enforced RBAC:** Hiding buttons or routes in React is purely UX convenience. Every endpoint checks authentication, permission key, and object-level scope (ownership / department / assignment).
2. **Fail Closed:** Missing permissions, invalid tokens, unexpected transition states, or unknown roles always deny access by default.
3. **Zero Hardcoded Secrets:** Passwords, JWT signing keys, storage credentials, SMTP secrets, and AI API keys live exclusively in environment variables or a production secret manager.
4. **Least Privilege Data Exposure:** Reporters never see internal staff notes, other users' tickets, or private storage paths.
5. **Immutable Accountability:** Privileged actions, authentication anomalies, ticket mutations, and master-data edits produce append-only audit log entries.

---

## 2. Authentication & Password Security

### 2.1 Password Hashing & Policy
- **Algorithm:** `Argon2id` (via `argon2-cffi` / `pwdlib`), tuned to OWASP recommended parameters (memory ≥ 64 MiB, iterations ≥ 3, parallelism tuned to deployment CPU).
- **Policy:** Minimum 12 characters recommended (configurable), reject known breached/common passwords and values matching email/institutional ID.
- **No Plaintext Recovery:** Passwords are never logged, emailed, or retrievable.

### 2.2 Staff Account Provisioning & First Login
- Staff accounts (`system_admin`, `hod`, `facility_manager`, `technician`, `faculty_staff`, `principal`) are provisioned by authorized college administrators.
- Temporary credentials set `users.must_change_password = true`.
- Middleware/dependencies block access to all non-auth endpoints until the user sets a personal password.
- Temporary credentials should expire if unused (future hardening enhancement in Phase 2).

### 2.3 Session & Token Handling
- **Cookies:** `HttpOnly`, `Secure` (HTTPS in production), `SameSite=Lax`.
- **Access Token:** Short-lived signed JWT (default 15 min) containing minimal claims (`sub`, `sid`, `iat`, `exp`). Role/permission lookups are verified against DB/cached server state to avoid stale elevated privileges after revocation.
- **Refresh Token:** Cryptographically random token stored **hashed (SHA-256)** in `user_sessions`, rotated on every refresh. Reuse of an already-rotated token revokes the entire `family_id` and records a high-severity audit event.
- **Lockout & Throttling:** Rate-limit login attempts per IP and per normalized account identifier; apply exponential backoff/temporary lockout (`locked_until`) after repeated failures. Use constant-time/generic errors to prevent account enumeration.

---

## 3. Role-Based Access Control (RBAC) Matrix

Legend: `All` = campus-wide, `Dept` = assigned department(s), `Assigned` = tickets assigned to user, `Own` = tickets reported by user, `—` = denied.

| Capability / Permission | Principal | System Admin | HOD | Facility Mgr | Technician | Faculty / Staff | Student |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Create ticket (text/voice/camera/AI draft) | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Read tickets | All | All | Dept | Dept | Assigned (+ Own) | Own | Own |
| Update ticket dept/priority/category | All | All | Dept | Dept | — | — | — |
| Assign / reassign technician | All | All | Dept | Dept | — | — | — |
| Start work (`assigned → in_progress`) | All | — | Dept | Dept | Assigned | — | — |
| Mark resolved (`in_progress → resolved`) | All | — | Dept | Dept | Assigned | — | — |
| Reject ticket (mandatory reason) | All | All | Dept | Dept | — | — | — |
| Verify / close resolved ticket | All | — | Dept | Dept | — | Own | Own |
| Reopen ticket (mandatory reason) | All | All | Dept | Dept | — | Own (policy) | Own (policy) |
| Post public comment | All | All | Dept | Dept | Assigned / Own | Own | Own |
| Read / post internal staff notes | All | All | Dept | Dept | Assigned | — | — |
| Upload resolution evidence | All | — | Dept | Dept | Assigned | — | — |
| Submit verification feedback | — | — | — | — | — | Own | Own |
| Manage departments/categories/locations | All | All | — | — | — | — | — |
| Manage SLA policies | All | All | Read | Read | — | — | — |
| Provision / manage users & staff | All | All | — | — | — | — | — |
| Manage roles & permissions | All | Restricted* | — | — | — | — | — |
| View analytics & reports | All | All | Dept | Dept | Own metrics | — | — |
| Export analytics CSV | All | All | Dept | Dept | — | — | — |
| Read audit logs | All | All | — | — | — | — | — |
| Modify system settings | All | All | — | — | — | — | — |

*\*System Administrator cannot remove/downgrade the `principal` role or grant themselves higher authority than Principal without Principal governance (enforced in backend service rules).*

---

## 4. Application Security Controls

| Threat | Mitigation Strategy |
| --- | --- |
| **SQL Injection** | SQLAlchemy parameterized ORM/Core queries exclusively; strict allowlist for sort/filter column names; no string-interpolated SQL. |
| **XSS (Cross-Site Scripting)** | React automatic output escaping; forbid `dangerouslySetInnerHTML`; strict `Content-Security-Policy` (CSP); sanitize any rich previews if ever introduced. |
| **CSRF (Cross-Site Request Forgery)** | `SameSite=Lax` cookies + double-submit synchronizer token (`rpsit_csrf_token` cookie ↔ `X-CSRF-Token` header) verified on all state-changing routes + strict `Origin`/`Referer` validation. |
| **IDOR / Broken Access Control** | UUID primary keys + mandatory server-side scope predicates on every query + automated negative RBAC Pytest suite verifying cross-user & cross-dept denial (`403`/`404`). |
| **CORS Misconfiguration** | Explicit `ALLOWED_ORIGINS` allowlist in production; never `*` with `allow_credentials=True`. |
| **Mass Assignment** | Strict Pydantic v2 input schemas with `extra="forbid"`; server controls `status`, `reporter_id`, `ai_confidence`, `sla_status`, timestamps, and `version`. |
| **CSV Formula Injection** | Escape cell values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` during CSV exports. |
| **Rate Limit Abuse / DoS** | Edge/reverse-proxy + application rate limiting on auth, AI draft endpoints, uploads, and ticket creation. |
| **Transport & Browser Headers** | HTTPS only in production with HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, restricted `Permissions-Policy` (camera & microphone scoped to same origin). |

---

## 5. File Upload & Private Storage Security

1. **Allowlists Only:**
   - Images: `image/jpeg`, `image/png`, `image/webp`
   - Voice Audio: `audio/webm`, `audio/ogg`, `audio/wav`, `audio/mp4` / `audio/mpeg` (configurable via env/settings)
   - Explicitly reject executable, script, HTML, SVG (XSS risk), and archive uploads.
2. **Magic-Byte Verification:** Validate file headers on the server; never trust client-supplied `Content-Type` or filename extension alone.
3. **Size & Count Limits:** Configurable `MAX_IMAGE_UPLOAD_MB`, `MAX_AUDIO_UPLOAD_MB`, and max attachments per ticket enforced both at reverse proxy and FastAPI layers.
4. **Safe Naming & Metadata:** Generate opaque UUID object keys (`storage_key`); sanitize `original_filename` for display only; strip unnecessary image EXIF/GPS metadata during processing where appropriate (configurable privacy enhancement).
5. **Private Bucket + Signed URLs:** Object storage bucket is **100% private** (no public ACL). Access occurs solely via backend-issued short-lived pre-signed GET URLs (e.g., 60–300 seconds) after RBAC verification.
6. **Malware Scanning Hook:** Leave an adapter seam for optional ClamAV/cloud scanning before promoting files in production deployments.
7. **Draft Cleanup:** Unsubmitted draft media carries `expires_at` and is purged by the background worker to prevent storage bloat and retain no orphaned personal media.

---

## 6. AI, Voice & Vision Privacy & Safety Guidelines

- **Explicit Voice & Vision Consent:** Backend (`/api/v1/voice/*`, `/api/v1/vision/analyze`) and frontend (`VoiceComplaintInput`, `CameraComplaintInput`) require explicit user consent before recording audio or sending photographs to external AI providers.
- **Human Review Mandatory:** Backend rejects AI-assisted tickets lacking `user_confirmed_ai=true`, rejects unconfirmed voice `source_ai_log_id` (`confirmed_at` null), rejects unconfirmed `source_vision_analysis_ids` (`user_confirmed_at` null), and rejects unconfirmed `source_classification_id` (`reviewed_at` null). Administrative overrides of AI classifications require a mandatory `correction_reason` and write an append-only audit log entry.
- **Image Integrity & Privacy:** Uploaded photos undergo magic-byte inspection plus Pillow container verification (`verify()`, pixel-bomb `MAX_IMAGE_PIXELS` cap, actual format & dimension enforcement) before private storage. Original evidence files are never overwritten by client-side analysis copies.
- **Voice & Image Ownership & Retention:** Voice sessions, transcriptions, and image analyses enforce strict owner-only access (`404` to unauthorized users). Unsubmitted temporary media carries `expires_at` (`VOICE_AUDIO_RETENTION_HOURS` / `VISION_IMAGE_RETENTION_HOURS`), is purged on `DELETE` or expiry sweeps, and is never used for model training without separate institutional policy approval.
- **Prompt Injection Defense:** Treat user descriptions, transcripts, and OCR text strictly as untrusted data delimited from system instructions. Never allow LLM output to execute SQL, assign privileges, bypass validation, or set arbitrary status values.
- **Data Minimization:** Send only necessary text/media and active department/category names to AI providers—never send user emails, phone numbers, roll numbers, passwords, or audit logs to external AI APIs.
- **Vendor Approval:** Obtain RPSIT administration approval for external AI API data-retention and privacy policies prior to sending real student/staff voice or image data.
- **Redacted Logging:** Never dump raw binary audio, transcripts, API keys, or PII into standard application logs or `audit_logs`.

---

## 7. Audit Logging Policy

Mandatory events written to append-only `audit_logs`:
- Authentication: login success/failure, lockout, logout, refresh reuse detection, password change/reset.
- Users & RBAC: user provisioning, activation/deactivation, role/scope changes, permission changes.
- Tickets: creation, assignment/reassignment, priority/department changes, rejection, resolution, reopen, closure.
- Master Data: department, category, location, and SLA policy create/update/deactivate.
- Storage & Exports: analytics CSV exports, privileged signed URL generation (configurable).
- System Settings: non-secret configuration changes.

Application database role used by the running API must not execute `UPDATE`/`DELETE` on `audit_logs` in production (enforce via PostgreSQL grants).

---

## 8. Database Backup & Recovery Strategy

- **Automated Daily Backups:** Encrypted `pg_dump` (custom format) or managed PostgreSQL point-in-time recovery (PITR) stored separately from the primary DB host.
- **Object Storage Durability:** Bucket versioning and lifecycle rules aligned with approved institutional retention policy.
- **Restore Drills:** Periodically test restoring backups to an isolated environment to verify integrity (untested backups are not reliable backups).
- **Retention & RPO/RTO:** Exact retention windows, RPO, and RTO must be confirmed by RPSIT IT administration prior to production deployment.

---

## 9. Secure Error Handling & Secrets Management

- Never return Python tracebacks, SQL errors, internal file paths, or env var names to clients.
- Map unhandled exceptions to generic `500 INTERNAL_ERROR` with a traceable `request_id`.
- `.env` files are git-ignored; `.env.example` contains placeholders only.
- Rotate JWT signing keys, DB credentials, and API keys immediately on suspected exposure or staff offboarding.
- Run automated dependency/vulnerability checks (`pip-audit`, `npm audit`) and secret scanning in GitHub Actions CI.

---

## 10. Smart Routing & Assignment Governance (Prompt 14)

- **No Black-Box Auto-Assignment:** `auto_assign_enabled` defaults to `false`; every recommendation explicitly sets `requires_human_approval=true` and exposes its exact `scoring_weights_json`, `score_breakdown_json`, and plain-language `explanation_text`.
- **RBAC & Department Scoping:** All `/api/v1/routing/*` reads/actions require `tickets:assign:all` or `tickets:assign:department`. Department-scoped leads (HODs / Facility Managers) are strictly restricted to their authorized departments across recommendations, unassigned counts, overrides, technician workloads, and skills (checking both `User.department_id` and active `DepartmentMembership`).
- **Concurrency & Duplicate Protection:** Assignment and override operations validate `expected_version` (`409 VERSION_CONFLICT`) and reject re-finalization of `assigned`, `overridden`, or `rejected` recommendations (`409 DUPLICATE_RESOURCE`) within one DB transaction.
- **Accountability & Verified Data Only:** Overrides and rejections require a mandatory reason (`min_length=5`) written to append-only `audit_logs`. Unrecorded technician availability is marked `unknown` (never assumed available), and unset SLA policies report `not_configured`.

---

## 11. Predictive Intelligence & Workflow Automation Safety (Prompt 16)

- **No Fabricated Predictions or PII Exposure:** All analytics and statistical maintenance estimates are derived strictly from verified DB records with zero PII in aggregate summaries. When history is below threshold, the system explicitly reports `"Insufficient historical data for reliable prediction."`.
- **Non-Destructive Duplicate Detection:** Potential duplicates are surfaced for human review only; complaints are never automatically merged, hidden, or deleted.
- **Automation Allowlist & Loop Protection:** `WorkflowAutomationEngine` permits only five approved low-risk actions (never auto-closing or falsely resolving tickets), enforces unique `idempotency_key` deduplication, caps retries, and blocks nested recursion (`depth > 2`).
- **Department Isolation & Auditability:** Intelligence reads and review actions enforce department scope server-side; configuration changes, anomaly decisions, recommendation approvals/rejections/conversions, asset edits, and automation executions are written to append-only `audit_logs`.

---

## 12. Real-Time Notification & Communication Security (Prompt 17)

- **WebSocket & Ownership Isolation:** `WS /api/v1/ws/notifications` authenticates via verified JWT (`rpsit_access_token` cookie or token) and active user check (`4401`/`4403` on failure). All inbox reads, mark-read, archive, and push subscription endpoints enforce `recipient_id == ctx.user.id`.
- **Safe Templates & Lock-Screen Privacy:** `safe_render_template` escapes all dynamic placeholders (`html.escape`) to prevent HTML/template injection; Web Push payloads omit private complaint text and send generic prompts with secure app links.
- **No Unconfigured Delivery Claims:** `DisabledEmailProvider` and `DisabledPushProvider` fail closed as `skipped` when SMTP/VAPID env vars are unset; credentials are never logged or returned to clients.

---

## 13. Analytics Isolation & Report Export Security (Prompt 18)

- **Department Isolation on Queries & Downloads:** All `/api/v1/analytics/*` and `/api/v1/reports/*` endpoints enforce `analytics:read:all` vs `analytics:read:department`; department leads cannot query other departments or download campus-wide reports (`403 PERMISSION_DENIED`).
- **Private Storage & Safe Exports:** Generated CSV, XLSX, and PDF files are stored in private backend storage (never public static folders) with SHA-256 checksums, formula-injection neutralization (`escape_csv_cell`), and mandatory audit logging on generation and download.

---

## 14. Prompt 19 Security & Hardening Controls

- **HTTP & Payload Hardening (`backend/app/main.py`):** Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(self), geolocation=()`, `Cache-Control: no-store` on `/api/v1/*`, and rejects `Content-Length > 25 MB` early with `413 PAYLOAD_TOO_LARGE`.
- **WebSocket Session Revocation:** `WS /api/v1/ws/notifications` verifies both JWT signature/expiry and active, unrevoked `UserSession` (`sid`) in the database.
- **Expensive Endpoint Rate Limiting & Scoped Caching:** `POST /api/v1/intelligence/runs` (10/min) and `POST /api/v1/reports/generate` (20/min) enforce sliding-window per-user limits; `ScopedTTLCache` keys analytics strictly by caller scope.
- **CI/CD & Recovery:** Automated checks run via `.github/workflows/ci.yml`; encrypted backup & restore drills are documented in `infra/backups/RECOVERY_RUNBOOK.md`.
