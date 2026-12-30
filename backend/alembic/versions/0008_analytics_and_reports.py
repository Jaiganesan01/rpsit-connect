"""Add generated_reports, report_schedules, and report_generation_jobs tables.

Revision ID: 0008_analytics_and_reports
Revises: 0007_realtime_notifications
Create Date: 2026-12-29 21:00:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0008_analytics_and_reports"
down_revision = "0007_realtime_notifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "report_schedules",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("report_type", sa.String(60), nullable=False),
        sa.Column("format", sa.String(12), nullable=False, server_default="csv"),
        sa.Column("frequency", sa.String(24), nullable=False, server_default="weekly"),
        sa.Column("filters_json", sa.JSON(), nullable=False),
        sa.Column("department_scope_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True),
        sa.Column("recipient_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(36), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_report_schedules_enabled_next", "report_schedules", ["is_enabled", "next_run_at"])

    op.create_table(
        "generated_reports",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("report_type", sa.String(60), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("format", sa.String(12), nullable=False),
        sa.Column("filters_json", sa.JSON(), nullable=False),
        sa.Column("summary_json", sa.JSON(), nullable=False),
        sa.Column("metric_definitions_json", sa.JSON(), nullable=False),
        sa.Column("row_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("storage_key", sa.Text(), nullable=True),
        sa.Column("sha256_checksum", sa.String(64), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="completed"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("department_scope_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True),
        sa.Column("schedule_id", sa.String(36), sa.ForeignKey("report_schedules.id", ondelete="SET NULL"), nullable=True),
        sa.Column("generated_by", sa.String(36), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_generated_reports_creator_time", "generated_reports", ["generated_by", "created_at"])
    op.create_index("ix_generated_reports_type_time", "generated_reports", ["report_type", "created_at"])

    op.create_table(
        "report_generation_jobs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("schedule_id", sa.String(36), sa.ForeignKey("report_schedules.id", ondelete="CASCADE"), nullable=True),
        sa.Column("idempotency_key", sa.String(180), nullable=False, unique=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="completed"),
        sa.Column("generated_report_id", sa.String(36), sa.ForeignKey("generated_reports.id", ondelete="SET NULL"), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_report_jobs_schedule_time", "report_generation_jobs", ["schedule_id", "started_at"])


def downgrade() -> None:
    op.drop_index("ix_report_jobs_schedule_time", table_name="report_generation_jobs")
    op.drop_table("report_generation_jobs")
    op.drop_index("ix_generated_reports_type_time", table_name="generated_reports")
    op.drop_index("ix_generated_reports_creator_time", table_name="generated_reports")
    op.drop_table("generated_reports")
    op.drop_index("ix_report_schedules_enabled_next", table_name="report_schedules")
    op.drop_table("report_schedules")
