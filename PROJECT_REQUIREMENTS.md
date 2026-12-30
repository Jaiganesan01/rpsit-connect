# RPSIT CONNECT — Project Requirements

**Document Version:** 1.0 (Prompt 01 Baseline)  
**Institution:** R P Sarathy Institute of Technology (RPSIT)  
**Platform Tagline:** One Campus. One Platform. Faster Solutions.

---

## 1. Purpose & Vision

RPSIT CONNECT is a centralized, AI-powered Smart Campus Complaint, Maintenance & Service Management Platform designed for R P Sarathy Institute of Technology.

It unifies students, faculty, administrative/support staff, technicians, department heads (HODs), facility/service managers, system administrators, and the Principal on a single responsive web application and installable Progressive Web App (PWA).

### Core Objectives

1. Reduce friction in reporting campus issues through text, voice (Tamil, English, Tanglish), camera capture, and image upload.
2. Accelerate issue triage using configurable AI classification and smart routing while keeping users in full control before final submission.
3. Provide transparent real-time tracking from initial report to verified closure.
4. Enforce accountability via role-scoped workflows, SLA monitoring, escalations, evidence uploads, and immutable audit trails.
5. Equip leadership (Principal, HODs, Administrators) with reliable operational analytics without exposing sensitive reporter details unnecessarily.

---

## 2. Confirmed Project Decisions

| Area | Confirmed Decision |
| --- | --- |
| **Platform Type** | Responsive web application + installable PWA |
| **Architecture** | Single unified application (not separate disconnected apps) |
| **Target Users** | Students, faculty, and all college staff |
| **Highest Authority** | Principal – Super Admin |
| **AI Scope** | Voice AI + Camera/Vision AI + Classification + Smart Routing |
| **AI Safety Rule** | AI never silently submits complaints; users must review and confirm before submission |
| **Languages (AI & UI)** | AI STT: Tamil, English, Tanglish; UI: English with Tamil localization readiness |
| **Initial Departments** | 6 departments (see Section 3); extensible by administrators |
| **Provisioning** | Staff accounts provisioned by college admin with forced password change on first login |
| **Color Direction** | Deep Navy `#142B45`, Primary Blue `#2878B9`, Green `#16A36A`, Amber `#E8A33B`, Red `#D94C4C`, Background `#F5F7FA` |

---

## 3. Initial Departments

The following six operational departments are required at initial launch. Administrators must be able to create, update, deactivate (soft-disable), and configure categories for additional departments later without code changes.

| # | Department Name | Suggested Code | Example Scope (Illustrative Only — Confirm with RPSIT) |
| --- | --- | --- | --- |
| 1 | Water & Sanitation | `WATER_SANITATION` | Drinking water dispensers, plumbing leaks, restroom hygiene/fixtures |
| 2 | IT & Network | `IT_NETWORK` | Wi-Fi/LAN outages, lab workstations, projectors, AV/network points |
| 3 | Classroom Maintenance | `CLASSROOM_MAINT` | Desks, chairs, boards, doors, windows, podiums, classroom fittings |
| 4 | Housekeeping | `HOUSEKEEPING` | Cleaning schedules, waste disposal, spills, common area upkeep |
| 5 | Electrical | `ELECTRICAL` | Lighting, fans, power sockets, switches, circuit/backup power issues |
| 6 | Civil & Infrastructure | `CIVIL_INFRA` | Structural cracks, flooring, roofing, seepage, pathways, drainage |

> **Assumption Notice:** Specific issue categories, sub-locations, and department ownership boundaries must be reviewed and approved by RPSIT administration prior to go-live.

---

## 4. User Roles & High-Level Responsibilities

All permissions are strictly enforced on the backend API (see [SECURITY_GUIDELINES.md](./SECURITY_GUIDELINES.md) for the complete permission matrix).

| Role Key | Display Name | Scope | Core Responsibilities |
| --- | --- | --- | --- |
| `principal` | Principal – Super Admin | Campus-wide | Executive oversight, dashboards, SLA/escalation visibility, cross-department overrides, audit log review, strategic governance, final administrative authority |
| `system_admin` | System Administrator | Campus-wide | User & staff provisioning, RBAC configuration, department/category/location/SLA management, AI provider & system settings, audit log monitoring |
| `hod` | HOD / Department Head | Assigned department(s) | Department ticket oversight, priority adjustment, escalation handling, assignment oversight, departmental performance analytics, staff coordination |
| `facility_manager` | Facility / Service Manager | Assigned department(s) / campus services | Ticket triage, technician assignment/reassignment, SLA tracking, rejection review, resolution quality review |
| `technician` | Technician / Maintenance Staff | Assigned tickets only | View assigned tasks, accept/start work, post internal/public progress updates, upload before/after evidence, mark tickets resolved with mandatory resolution notes |
| `student` | Student | Own submitted tickets | Report issues (text/voice/camera/upload), review AI draft, track own tickets, comment, upload supporting media, verify resolution, reopen (within policy), submit feedback |
| `faculty_staff` | Faculty / Staff | Own submitted tickets (+ optional classroom/lab context) | Same reporting/tracking capabilities as students; may additionally submit department/facility issues encountered during teaching or administrative duties |

> **Multi-Role & Department Scoping:** A user may hold scoped department assignments (e.g., an HOD assigned to one department, or a Facility Manager covering two departments). The database schema supports `user_roles` with optional `department_id` scoping to avoid duplicating role records.

---

## 5. Core Ticket Lifecycle

### 5.1 Canonical States

```text
Submitted
  → AI Classified
  → Pending Assignment
  → Assigned
  → In Progress
  → Resolved
  → Verified / Closed
```

### 5.2 Supported Alternate & Exception Transitions

| From State | To State | Allowed Actors | Rules / Mandatory Fields |
| --- | --- | --- | --- |
| *(Draft Preview)* | `submitted` | Reporter (`student`, `faculty_staff`, authorized staff) | Explicit user confirmation required; AI never creates a ticket directly |
| `submitted` | `ai_classified` | System (AI pipeline / confirmed AI metadata) | Stores AI metadata snapshot; falls through cleanly to `pending_assignment` even if AI is unavailable/skipped |
| `submitted` | `pending_assignment` | System (fallback when AI unavailable or skipped) | Ensures reporting never blocks when AI providers fail |
| `ai_classified` | `pending_assignment` | System | Default transition ready for triage/routing |
| `pending_assignment` | `assigned` | `facility_manager`, `hod`, `system_admin`, `principal` | Must specify active target technician/assignee and record in `ticket_assignments` |
| `assigned` | `assigned` (Reassign) | `facility_manager`, `hod`, `system_admin`, `principal` | Preserves prior assignment row (`unassigned_at`, reason) for full audit history |
| `assigned` | `in_progress` | Assigned `technician`, `facility_manager`, `hod` | Marks work start timestamp |
| `in_progress` | `resolved` | Assigned `technician`, `facility_manager`, `hod` | Mandatory resolution notes; resolution photo/evidence encouraged (configurable per category) |
| `resolved` | `verified_closed` | Ticket reporter (or auto-close policy if later approved) | Closes ticket and enables/records user feedback |
| `resolved` | `reopened` | Ticket reporter, `facility_manager`, `hod`, `principal` | Mandatory reopen reason; increments `reopen_count` |
| `verified_closed` | `reopened` | `hod`, `facility_manager`, `system_admin`, `principal` | Mandatory reason; restricted to authorized roles |
| `reopened` | `assigned` / `in_progress` | `facility_manager`, `hod`, `technician`, `principal` | Re-enters active resolution workflow |
| `submitted` / `ai_classified` / `pending_assignment` / `assigned` / `in_progress` | `rejected` | `facility_manager`, `hod`, `system_admin`, `principal` | **Mandatory rejection reason**; visible to reporter; logged in audit history |

> **State Integrity Rule:** Every state transition must execute inside a single database transaction that updates `tickets.status`, inserts an immutable row into `ticket_status_history`, writes to `audit_logs` where privileged, and queues relevant notifications.

---

## 6. Functional Requirements Summary

| ID | Module | Requirement |
| --- | --- | --- |
| **FR-01** | Auth & User Management | Secure sign-in/out, session refresh/revocation, admin-provisioned staff accounts, forced first-login password change, self-registration or institution-verified onboarding for students (TBD — see Assumptions). |
| **FR-02** | RBAC & Scope | Enforce 7 roles and department/ownership scoping on every backend endpoint; allow Principal/System Admin to inspect and manage permissions safely. |
| **FR-03** | Department & Master Data | CRUD & soft-deactivation for departments, categories, locations, and SLA policies without code changes. |
| **FR-04** | Multi-Modal Reporting | Submit tickets via text, voice recording (Tamil/English/Tanglish), live camera capture, and file upload (multiple images/media within configured limits). |
| **FR-05** | Human-in-the-Loop AI | Draft analysis endpoints return transcript, translated/normalized summary, suggested category, department, priority, location cues, and confidence scores. User must review, edit if desired, and explicitly confirm submission. |
| **FR-06** | Smart Routing | Suggest or route tickets to the mapped department/category queue based on confirmed metadata and fallback rules. |
| **FR-07** | Assignment & Work Execution | Assign/reassign technicians with audit trail; technicians accept, log progress updates, add before/after evidence, and submit resolution notes. |
| **FR-08** | Comments & Internal Notes | Public comments visible to reporter & handlers; internal staff-only notes strictly hidden from reporters on the backend. |
| **FR-09** | Verification & Feedback | Reporter verifies resolution or reopens with reason; structured rating (1–5) and optional comment stored after resolution/closure. |
| **FR-10** | SLA & Escalation | Associate tickets with active SLA policies (response & resolution targets); track status (`on_track`, `at_risk`, `breached`), emit alerts, and log escalation events. |
| **FR-11** | Notifications | In-app notification center (read/unread, deep links) + configurable email delivery for assignment, status changes, rejections, escalations, and resolutions. |
| **FR-12** | Analytics & Reports | Role-scoped dashboards for Principal, HODs, Facility Managers, and Admins (volumes, SLA compliance, resolution times, backlog, category trends, feedback scores) with CSV export (future phase). |
| **FR-13** | Audit Logging | Append-only audit logs covering authentication events, role/user changes, ticket mutations, assignments, rejections, reopens, master-data updates, and privileged attachment access. |
| **FR-14** | PWA Support | Installable manifest, responsive mobile-first layouts, offline fallback screen, cached app shell, and clear online/offline status feedback. |
| **FR-15** | Localization Readiness | All UI copy externalized via i18n keys supporting English (`en`) initially and Tamil (`ta`) without structural refactoring. |

---

## 7. Non-Functional Requirements

- **Security:** Argon2id password hashing, HttpOnly/Secure/SameSite session cookies, CSRF protection, rate limiting, strict validation, private attachment storage with short-lived signed URLs, zero hardcoded secrets.
- **Reliability:** Graceful degradation if AI providers or email services are temporarily unavailable (manual ticket submission still succeeds).
- **Performance (Target Benchmarks — to be validated under load):**
  - Standard API reads (p95): < 300 ms
  - Ticket creation without AI wait (p95): < 500 ms
  - Async/timeout-bounded AI draft analysis: configurable timeout (e.g., 15–30 s) with clear loading and fallback states
- **Accessibility:** WCAG 2.1 AA target for color contrast, keyboard navigation, focus states, labels, and screen-reader semantics.
- **Maintainability:** Strict TypeScript on frontend, typed Python 3.12 + Pydantic v2 on backend, automated migrations, Pytest + Playwright test suites, GitHub Actions CI.
- **Observability:** Structured JSON logs with correlation/request IDs, health/readiness endpoints, PII-safe error reporting.

---

## 8. Out of Scope for Prompt 01

The following are intentionally deferred to later prompts per [DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md):
- Implementing the 16+ functional modules and UI screens.
- Building real AI provider integrations or mock/fake AI responses.
- Creating hardcoded production college data, building inventories, or staff records.
- Deploying live infrastructure or configuring production secrets.

---

## 9. Explicit Assumptions & Pending Institutional Decisions

The following items are **not assumed as official RPSIT policy** and must be confirmed by college administration before production launch:

1. **Campus Locations Hierarchy:** Exact names/codes of blocks, buildings, floors, classrooms, laboratories, hostels, canteens, parking, and outdoor zones.
2. **Official SLA Timings:** Target response and resolution durations per priority level (`low`, `medium`, `high`, `critical`) and per department/category, plus working hours vs. 24×7 calendar rules and holiday calendars.
3. **Auto-Close Policy:** Whether `resolved` tickets auto-close after `N` days with no reporter response (and how many days `N` should be).
4. **Student Onboarding Method:** Institutional email domain verification/SSO (e.g., Google Workspace / Microsoft 365) vs. admin-bulk CSV import vs. register-number verification workflow.
5. **Reopen Limits:** Maximum number of days after `resolved`/`verified_closed` during which a reporter may reopen a ticket.
6. **Mandatory Resolution Evidence:** Which categories strictly require photographic proof before marking `resolved`.
7. **Anonymous vs. Named Reporting:** Whether reporters' identities are visible to technicians or masked outside leadership/admin roles (default baseline: visible to assigned/authorized staff; optional privacy policy decision pending).
8. **AI Data Residency & Vendor Approval:** Which STT, LLM, and Vision providers are approved for institutional media/audio processing and applicable data-retention terms.
9. **Backup Retention & RPO/RTO:** Required backup retention duration and recovery objectives under college IT policy.
10. **Escalation Matrix:** Official escalation hierarchy (e.g., Technician → Facility Manager → HOD → Principal) and exact thresholds.
11. **Smart Routing Weights & Capacity Caps (Prompt 14):** Initial default weights (`skill_match: 40`, `workload_balance: 30`, `availability: 20`, `sla_urgency: 10`) are configurable operational baselines stored in `routing_configurations`, not official RPSIT policy. Technician skills, shift availability, and `max_active_tickets` caps must be configured by authorized administrators before relying on them operationally.
12. **Intelligence Thresholds, Asset Registry & Scheduler (Prompt 16):** Default thresholds (`min_pattern_count=3`, `min_predictive_history_count=4`, `anomaly_multiplier=2.0`, `duplicate_similarity_threshold=0.45`) are configurable baselines in `intelligence_settings`. Background scheduling is disabled by default (`INTELLIGENCE_SCHEDULER_ENABLED=false`) and assets must be supplied by administrators. Prompt 15 (AI Chatbot Assistant) is intentionally skipped.
13. **Email SMTP & Web Push VAPID Configuration (Prompt 17):** External email (`EMAIL_ENABLED`, `SMTP_*`, `EMAIL_FROM_ADDRESS`) and Web Push (`PUSH_ENABLED`, `VAPID_*`) providers are disabled by default until institutional credentials are configured; `NOTIFICATION_MAX_RETRIES=3` and `NOTIFICATION_RETENTION_DAYS=90` are configurable baselines.
14. **Analytics & Report Retention (Prompt 18):** Generated report files expire after 30 days by default and exclude personal contact details unless explicitly authorized. Official college seals/logos are never invented on PDF exports.
