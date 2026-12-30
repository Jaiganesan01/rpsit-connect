# RPSIT CONNECT — Administrator & Principal User Guide

- **Bootstrap & Access:** Initial Principal account is created via `python -m app.cli create-principal` (password change enforced on first login). Staff/HOD/Technician accounts are provisioned by administrators via invitations.
- **Master Data Setup:** Configure Campus → Block → Floor → Room locations (`/admin/locations`), Categories (`/admin/categories`), and approved SLA Policies (`/admin/sla`) before relying on location analytics or SLA compliance.
- **Smart Routing (`/admin/assignments`):** Review AI-recommended departments and ranked technicians (with verified skills, workload, and recorded availability), approve assignments, or override/reject with mandatory audit reasons.
- **AI Intelligence (`/admin/intelligence`):** Run pattern, location, anomaly, duplicate, and statistical maintenance analyses; approve/convert recommendations into tickets or reject with reasons.
- **Analytics & Reports (`/admin/analytics`):** Filter by department, priority, granularity, and dates; preview and export formula-safe CSV, XLSX, or PDF reports or configure schedules.
- **Notifications & Announcements (`/admin/notifications`):** Publish role/department-scoped announcements, monitor delivery logs, retry failed emails, and manage bilingual templates.
