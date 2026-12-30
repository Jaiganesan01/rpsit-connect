"""Add duty_alert_dispatches table for on-duty SMS, 3-minute missed-call, and Principal fallback.

Revision ID: 0009_duty_alerts
Revises: 0008_analytics_and_reports
Create Date: 2026-12-29 23:50:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0009_duty_alerts"
down_revision = "0008_analytics_and_reports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "duty_alert_dispatches",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("ticket_id", sa.String(36), sa.ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("target_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("target_phone", sa.String(32), nullable=True),
        sa.Column("sms_status", sa.String(24), nullable=False, server_default="skipped"),
        sa.Column("sms_error", sa.Text(), nullable=True),
        sa.Column("response_deadline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("missed_call_status", sa.String(32), nullable=False, server_default="pending"),
        sa.Column("missed_call_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("missed_call_error", sa.Text(), nullable=True),
        sa.Column("fallback_triggered", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("escalated_to_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_duty_alert_dispatches_ticket_id", "duty_alert_dispatches", ["ticket_id"])
    op.create_index("ix_duty_alert_dispatches_department_id", "duty_alert_dispatches", ["department_id"])
    op.create_index("ix_duty_alert_dispatches_target_user_id", "duty_alert_dispatches", ["target_user_id"])
    op.create_index(
        "ix_duty_alerts_missed_due",
        "duty_alert_dispatches",
        ["missed_call_status", "response_deadline_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_duty_alerts_missed_due", table_name="duty_alert_dispatches")
    op.drop_index("ix_duty_alert_dispatches_target_user_id", table_name="duty_alert_dispatches")
    op.drop_index("ix_duty_alert_dispatches_department_id", table_name="duty_alert_dispatches")
    op.drop_index("ix_duty_alert_dispatches_ticket_id", table_name="duty_alert_dispatches")
    op.drop_table("duty_alert_dispatches")
