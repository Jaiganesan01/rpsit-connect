from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from app.db.seed import seed_baseline
from app.db.session import get_engine
from app.models.auth import Permission, Role, User
from app.models.master_data import Department, Location, SlaPolicy, SystemSetting


def test_health_probes_and_security_headers(client: TestClient) -> None:
    live = client.get("/health/live")
    assert live.status_code == 200
    body = live.json()
    assert body["data"]["status"] == "alive"
    assert "request_id" in body["meta"]
    assert live.headers["X-Content-Type-Options"] == "nosniff"
    assert live.headers["X-Frame-Options"] == "DENY"
    assert "X-Request-ID" in live.headers

    ready = client.get("/health/ready")
    assert ready.status_code == 200
    assert ready.json()["data"]["status"] == "ready"


def test_alembic_upgrade_downgrade_reversible(isolated_env: dict[str, Path]) -> None:
    inspector = inspect(get_engine())
    tables_before = set(inspector.get_table_names())
    expected_tables = {
        "roles",
        "permissions",
        "role_permissions",
        "departments",
        "users",
        "user_roles",
        "user_sessions",
        "invitations",
        "password_reset_tokens",
        "department_memberships",
        "categories",
        "locations",
        "sla_policies",
        "system_settings",
        "tickets",
        "ticket_attachments",
        "ticket_assignments",
        "ticket_comments",
        "ticket_status_history",
        "sla_tracking",
        "escalations",
        "feedback",
        "notifications",
        "announcements",
        "audit_logs",
        "voice_sessions",
        "voice_transcriptions",
        "image_analyses",
        "complaint_classifications",
        "classification_feedback",
        "technician_skills",
        "technician_availability",
        "routing_configurations",
        "routing_recommendations",
        "routing_recommendation_candidates",
        "assets",
        "intelligence_settings",
        "analysis_runs",
        "complaint_patterns",
        "prediction_results",
        "anomaly_alerts",
        "duplicate_detection_results",
        "maintenance_recommendations",
        "automation_rules",
        "automation_executions",
        "notification_preferences",
        "push_subscriptions",
        "notification_templates",
        "notification_delivery_attempts",
        "report_schedules",
        "generated_reports",
        "report_generation_jobs",
    }
    assert expected_tables.issubset(tables_before)

    cfg = Config(str(isolated_env["alembic_ini"]))
    cfg.set_main_option("script_location", str(isolated_env["alembic_ini"].parent / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{isolated_env['db_file'].as_posix()}")

    command.downgrade(cfg, "base")
    inspector_after_down = inspect(get_engine())
    assert expected_tables.isdisjoint(set(inspector_after_down.get_table_names()))

    command.upgrade(cfg, "head")
    inspector_after_up = inspect(get_engine())
    assert expected_tables.issubset(set(inspector_after_up.get_table_names()))


def test_baseline_seed_idempotent_and_contains_no_fake_institutional_data(db: Session) -> None:
    # Run seed a second time to verify idempotency
    seed_baseline(db)

    roles = db.scalars(select(Role)).all()
    assert len(roles) == 7
    assert {r.key for r in roles} == {
        "principal",
        "system_admin",
        "hod",
        "facility_manager",
        "technician",
        "faculty_staff",
        "student",
    }

    depts = db.scalars(select(Department)).all()
    assert len(depts) == 6
    assert {d.code for d in depts} == {
        "WATER_SANITATION",
        "IT_NETWORK",
        "CLASSROOM_MAINT",
        "HOUSEKEEPING",
        "ELECTRICAL",
        "CIVIL_INFRA",
    }

    perms = db.scalars(select(Permission)).all()
    assert len(perms) == 36

    settings = db.scalars(select(SystemSetting)).all()
    assert len(settings) == 5

    # Must NEVER fabricate default users, buildings, or unapproved SLA policies
    assert db.scalars(select(User)).all() == []
    assert db.scalars(select(Location)).all() == []
    assert db.scalars(select(SlaPolicy)).all() == []
