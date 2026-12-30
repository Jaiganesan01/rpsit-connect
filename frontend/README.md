# RPSIT CONNECT — Frontend

> **Status:** Prompts 01–09 implemented (Foundation, Design System, Landing Page, Responsive + PWA, Auth UI, Student Portal, Faculty/Staff Portal, Technician Portal, & Administrator/Principal Super Admin Portal).  
> **Next Step:** Backend FastAPI implementation & database migrations (Phases 2–9 in `../DEVELOPMENT_ROADMAP.md`).

## Routes
- `/` — Public **RPSIT CONNECT** landing page
- `/login` — Role-aware authentication portal (Student, Faculty/Staff, Technician, Department Head, Administrator, Principal)
- `/register/student` — Student self-registration request form (backend record verification required)
- `/forgot-password` — Password recovery request flow
- `/reset-password` — Token-gated password reset view (`?token=...`)
- `/invite/accept` — Admin-provisioned staff invitation verification & activation flow
- `/auth/change-password` — Forced first-login / personal password update flow
- `/auth/mfa` — Two-factor verification step (when required by backend)
- `/student/dashboard` — Student Dashboard (protected: `student` role)
- `/student/complaints/new` — Create Complaint with Text, Voice (EN/TA/Tanglish), & Camera/Image modes (`?mode=voice|camera`)
- `/student/complaints` — My Complaints list with filters, search, date range, sorting, and pagination
- `/student/complaints/:ticketId` — Complaint Details, 7-stage timeline, attachments, resolution verification, reopen & feedback
- `/student/notifications` — Student Notifications inbox
- `/student/profile` — Student Profile (verified read-only details + permitted preferences)
- `/faculty/dashboard` — Faculty & Staff Dashboard (protected: `faculty_staff` role)
- `/faculty/requests/new` — Create Service Request (reuses shared Text, Voice, & Camera workflow)
- `/faculty/requests` — My Requests list with status, category, search, date range, sorting, and pagination
- `/faculty/requests/:ticketId` — Request Details, timeline, verification, and permission-gated public comments
- `/faculty/department-requests` — Permission-controlled department requests (`tickets:read:department`)
- `/faculty/notifications` — Faculty & Staff Notifications inbox
- `/faculty/profile` — Staff Profile (provisioned read-only details + permissions + permitted preferences)
- `/technician/dashboard` — Technician Dashboard (5 real KPIs + recent assigned tickets)
- `/technician/tickets`, `/technician/tickets/in-progress`, `/technician/tickets/completed` — Assigned work queue with filters, search, category, date, priority sort & SLA display
- `/technician/tickets/:ticketId` — Maintenance detail, Start Work, Resolution + Evidence upload, Internal vs Public Notes, Delay Report, Escalation Request & History
- `/technician/notifications` — Technician Notifications inbox
- `/technician/profile` — Technician Profile (read-only role/department + permitted preferences)
- `/principal/dashboard` — Principal – Super Admin Dashboard (`principal`)
- `/admin/dashboard` — System Administrator Dashboard (`principal`, `system_admin`)
- `/department/dashboard` — HOD / Facility Manager Operations Dashboard (`principal`, `system_admin`, `hod`, `facility_manager`)
- `/admin/tickets`, `/admin/assignments`, `/admin/escalations`, `/admin/sla`, `/admin/analytics`, `/admin/profile` — Scoped administrative operations
- `/admin/departments`, `/admin/categories`, `/admin/locations`, `/admin/users`, `/admin/roles`, `/admin/notifications`, `/admin/audit-logs`, `/admin/settings` — Campus-wide administration (`principal`, `system_admin`)
- `/design-system` — Interactive Design System Reference preserved from Prompt 02

## Scripts
```bash
npm install
npm run dev          # Dev server (Service Worker intentionally disabled during HMR)
npm run typecheck    # TypeScript strict check
npm run test:auth    # Run authentication config, password policy, and API client unit tests
npm run test:student # Run student form validation, file checks, and API integration tests
npm run test:faculty    # Run faculty permission gating and API integration tests
npm run test:technician # Run technician SLA, resolution, delay, and API integration tests
npm run test:admin      # Run RBAC hierarchy, CSV safety, and admin API unit tests
npm run build        # Production build with code splitting
npm run preview      # Serve built PWA locally (enables Service Worker testing)
npm run verify:pwa   # Validate manifest, icon dimensions, offline page & sw.js safety rules
```

## Student Portal Backend API Dependencies
- `GET /api/v1/students/me/profile`, `PATCH /api/v1/students/me/profile` *(additional student-scoped endpoints beyond base `/users` table)*
- `GET /api/v1/students/me/dashboard-stats` *(student summary counts)*
- `GET /api/v1/departments`, `GET /api/v1/categories`, `GET /api/v1/locations`
- `POST /api/v1/tickets`, `GET /api/v1/tickets`, `GET /api/v1/tickets/{ticket_id}`, `GET /api/v1/tickets/{ticket_id}/history`
- `POST /api/v1/tickets/{ticket_id}/attachments`, `GET /api/v1/tickets/{ticket_id}/attachments/{attachment_id}/access-url`
- `POST /api/v1/tickets/{ticket_id}/transition` (confirm resolution / reopen with reason & `expected_version`)
- `POST /api/v1/tickets/{ticket_id}/feedback`
- `GET /api/v1/notifications`, `GET /api/v1/notifications/unread-count`, `POST /api/v1/notifications/{id}/read` (contract uses `POST`), `POST /api/v1/notifications/read-all`
- `POST /api/v1/ai/draft/media`, `POST /api/v1/ai/draft/transcribe`, `POST /api/v1/ai/draft/analyze-image`, `POST /api/v1/ai/draft/classify` (draft-only; future AI phase)

## Authentication Integration Notes
- API client (`src/services/apiClient.ts`) targets `VITE_API_BASE_URL` (default `/api/v1`) with `credentials: 'include'` and double-submit `X-CSRF-Token`.
- **Never fakes authentication:** When the backend auth service is not running, forms show an honest `backend_unavailable` or `network_error` banner without storing fake sessions or granting access.
- Role selection on `/login` only adjusts credential fields. Post-login routing strictly uses the backend-verified `user.role`.
- Planned backend endpoints consumed by `src/services/authApi.ts`:
  - `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/refresh`, `GET /api/v1/auth/me`
  - `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`, `POST /api/v1/auth/change-password`
  - `POST /api/v1/auth/mfa/verify`, `GET /api/v1/auth/invitations/validate`, `POST /api/v1/auth/invitations/accept`
  - `POST /api/v1/auth/register/student` (pending RPSIT student onboarding policy)

## Testing the PWA Locally
1. Run `npm run build` followed by `npm run preview` (or serve `dist/` over HTTPS in staging/production).
2. Open the preview URL in Chrome/Edge DevTools → **Application**:
   - **Manifest:** Confirm `RPSIT CONNECT`, `standalone`, `#142B45`, and all 3 icons load cleanly.
   - **Service Workers:** Confirm `sw.js` registers and activates cleanly.
   - **Network → Offline:** Refresh to verify `/offline.html` renders with honest offline messaging, and check the top offline status banner inside the SPA.
   - **Cache Storage:** Confirm only static assets (`offline.html`, `manifest.webmanifest`, `/icons/*`, `/assets/*`) are stored — never `/api/` or `/auth/`.
3. **Browser Note:** Automatic install prompts (`beforeinstallprompt`) are supported on Chromium browsers (Chrome/Edge/Android). On iOS Safari and unsupported desktop browsers, clicking **Install App** opens step-by-step manual installation instructions. Service workers require HTTPS in production (`localhost` is treated as secure for testing).

## Documentation
- [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) — Complete color tokens, typography scale, accessibility standards, responsive breakpoints, and reusable component catalog.

## Directory Overview
- `public/icons/` — PWA app icons (upcoming PWA phase)
- `src/app/providers/` — `ThemeProvider`, `I18nProvider`, `ToastProvider`
- `src/app/router/` — Role-aware navigation config (`navigation.ts`)
- `src/components/ui/` — Core accessible primitives (`Button`, `Input`, `Textarea`, `Select`, `Checkbox`, `Card`, `Badge`, `Avatar`, `Modal`, `ConfirmDialog`, `DropdownMenu`, `Tabs`, `SearchInput`)
- `src/components/data-display/` — `StatCard`, `TicketStatusBadge`, `PriorityBadge`, `DataTable`, `Pagination`
- `src/components/feedback/` — `Spinner`, `Skeleton`, `LoadingState`, `EmptyState`, `ErrorState`, `ToastViewport`
- `src/components/layout/` — `AppShell`, `Sidebar`, `TopBar`, `NotificationMenu`, `UserProfileMenu`, `Breadcrumb`, `PageHeader`
- `src/features/` — Domain feature modules (implemented in upcoming phases)
- `src/i18n/locales/` — English (`en/`) and Tamil (`ta/`) translation dictionaries
- `src/lib/` — Pure client utilities (`cn.ts`)
- `src/styles/` — Centralized design tokens (`tokens.css`) and Tailwind/base stylesheet (`globals.css`)
- `src/types/` — Shared TypeScript domain and navigation types
- `tests/e2e/` — Playwright end-to-end tests (upcoming phase)
