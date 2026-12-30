# RPSIT CONNECT — Incident Response Guide

## 1. Severity & Initial Triage
1. Check `/health/ready` and structured JSON API logs (`X-Request-ID` correlation).
2. Inspect `audit_logs` (`/api/v1/audit-logs`) for anomalous authentication failures, role changes, or report downloads.

## 2. Security Incident Actions
- **Suspected Account Compromise:** Deactivate account via Admin Users (`/api/v1/users/{id}`), revoke active sessions (`/api/v1/auth/sessions/{id}`), and require password reset.
- **Suspected Secret Exposure:** Immediately rotate `JWT_SECRET_KEY`, `STORAGE_SIGNING_SECRET`, database passwords, and external AI/SMTP keys, then redeploy.
- **Failed Notification / Automation Spike:** Check `/api/v1/notifications/admin/failed` and `/api/v1/automation/executions`; disable faulty automation rules via `PATCH /api/v1/automation/rules/{id}` without interrupting core ticket submission.
