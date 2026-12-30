# RPSIT CONNECT — Database Migration Guide

All schema changes are managed strictly with Alembic (`backend/alembic/versions/`). `Base.metadata.create_all()` is never used in staging or production.

## Revision Chain
1. `0001_initial_schema` — 25 core tables (auth, RBAC, departments, categories, locations, tickets, SLA, escalations, feedback, notifications, audit logs).
2. `0002_voice_processing` — `voice_sessions`, `voice_transcriptions`.
3. `0003_vision_analysis` — `image_analyses`.
4. `0004_complaint_classification` — `complaint_classifications`, `classification_feedback`.
5. `0005_smart_routing` — `technician_skills`, `technician_availability`, `routing_configurations`, `routing_recommendations`, `routing_recommendation_candidates`.
6. `0006_intelligence_automation` — `assets`, `intelligence_settings`, `analysis_runs`, `complaint_patterns`, `prediction_results`, `anomaly_alerts`, `duplicate_detection_results`, `maintenance_recommendations`, `automation_rules`, `automation_executions`.
7. `0007_realtime_notifications` — `notification_preferences`, `push_subscriptions`, `notification_templates`, `notification_delivery_attempts` + columns on `notifications`/`announcements`.
8. `0008_analytics_and_reports` — `report_schedules`, `generated_reports`, `report_generation_jobs` (**52 tables total**).

## Commands
```bash
cd backend
python -m alembic current
python -m alembic upgrade head
python -m alembic downgrade -1   # Roll back one revision after verifying backup
```
