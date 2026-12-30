"""Add real-time notifications, preferences, push subscriptions, templates, and delivery attempts.

Revision ID: 0007_realtime_notifications
Revises: 0006_intelligence_automation
Create Date: 2026-12-29 20:50:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0007_realtime_notifications"
down_revision = "0006_intelligence_automation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("notifications") as batch_op:
        batch_op.add_column(sa.Column("category", sa.String(30), nullable=False, server_default="complaints"))
        batch_op.add_column(sa.Column("action_url", sa.String(255), nullable=True))
        batch_op.add_column(sa.Column("idempotency_key", sa.String(180), nullable=True))
        batch_op.add_column(sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_index("ix_notifications_idempotency_key", ["idempotency_key"], unique=True)
        batch_op.create_index(
            "ix_notifications_delivery_retry",
            ["channel", "delivery_status", "next_retry_at"],
        )

    with op.batch_alter_table("announcements") as batch_op:
        batch_op.add_column(sa.Column("department_id", sa.String(36), nullable=True))
        batch_op.create_foreign_key(
            "fk_announcements_department_id",
            "departments",
            ["department_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.add_column(sa.Column("priority", sa.String(20), nullable=False, server_default="normal"))
        batch_op.add_column(sa.Column("publication_status", sa.String(20), nullable=False, server_default="published"))
        batch_op.add_column(sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "notification_preferences",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("in_app_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("email_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("push_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("complaint_updates", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("assignment_updates", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("sla_reminders", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("intelligence_alerts", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("announcements", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("digest_frequency", sa.String(24), nullable=False, server_default="immediate"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("endpoint_hash", sa.String(64), nullable=False),
        sa.Column("p256dh_key", sa.String(255), nullable=False),
        sa.Column("auth_key", sa.String(255), nullable=False),
        sa.Column("user_agent", sa.String(512), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("failure_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "endpoint_hash", name="uq_push_sub_user_endpoint"),
    )
    op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])

    op.create_table(
        "notification_templates",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("template_key", sa.String(60), nullable=False),
        sa.Column("channel", sa.String(20), nullable=False),
        sa.Column("locale", sa.String(10), nullable=False, server_default="en"),
        sa.Column("subject_template", sa.String(220), nullable=False),
        sa.Column("body_template", sa.Text(), nullable=False),
        sa.Column("html_template", sa.Text(), nullable=True),
        sa.Column("allowed_variables_json", sa.JSON(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("updated_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("template_key", "channel", "locale", name="uq_notif_template_key_chan_loc"),
    )
    op.create_index("ix_notification_templates_template_key", "notification_templates", ["template_key"])

    op.create_table(
        "notification_delivery_attempts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("notification_id", sa.String(36), sa.ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False),
        sa.Column("attempt_number", sa.Integer(), nullable=False),
        sa.Column("channel", sa.String(20), nullable=False),
        sa.Column("provider_name", sa.String(40), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_notif_attempts_notif_time",
        "notification_delivery_attempts",
        ["notification_id", "attempted_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_notif_attempts_notif_time", table_name="notification_delivery_attempts")
    op.drop_table("notification_delivery_attempts")
    op.drop_index("ix_notification_templates_template_key", table_name="notification_templates")
    op.drop_table("notification_templates")
    op.drop_index("ix_push_subscriptions_user_id", table_name="push_subscriptions")
    op.drop_table("push_subscriptions")
    op.drop_table("notification_preferences")

    with op.batch_alter_table("announcements") as batch_op:
        batch_op.drop_column("starts_at")
        batch_op.drop_column("publication_status")
        batch_op.drop_column("priority")
        batch_op.drop_constraint("fk_announcements_department_id", type_="foreignkey")
        batch_op.drop_column("department_id")

    with op.batch_alter_table("notifications") as batch_op:
        batch_op.drop_index("ix_notifications_delivery_retry")
        batch_op.drop_index("ix_notifications_idempotency_key")
        batch_op.drop_column("archived_at")
        batch_op.drop_column("next_retry_at")
        batch_op.drop_column("delivered_at")
        batch_op.drop_column("idempotency_key")
        batch_op.drop_column("action_url")
        batch_op.drop_column("category")
