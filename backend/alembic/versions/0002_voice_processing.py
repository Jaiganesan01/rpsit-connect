"""Add voice_sessions, voice_transcriptions, and draft attachment expiry.

Revision ID: 0002_voice_processing
Revises: 0001_initial_schema
Create Date: 2026-12-29 00:50:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_voice_processing"
down_revision: Union[str, Sequence[str], None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("ticket_attachments") as batch_op:
        batch_op.add_column(sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "voice_sessions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("attachment_id", sa.String(length=36), nullable=True),
        sa.Column("language_preference", sa.String(length=20), nullable=False, server_default="auto"),
        sa.Column("consent_accepted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("consent_recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=24), nullable=False, server_default="active"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["attachment_id"], ["ticket_attachments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_voice_sessions_expires_at", "voice_sessions", ["expires_at"], unique=False)
    op.create_index("ix_voice_sessions_user_status", "voice_sessions", ["user_id", "status"], unique=False)

    op.create_table(
        "voice_transcriptions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("voice_session_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("attachment_id", sa.String(length=36), nullable=True),
        sa.Column("ticket_id", sa.String(length=36), nullable=True),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("model", sa.String(length=80), nullable=False),
        sa.Column("requested_language_mode", sa.String(length=20), nullable=False, server_default="auto"),
        sa.Column("detected_language", sa.String(length=20), nullable=False, server_default="uncertain"),
        sa.Column("raw_transcript", sa.Text(), nullable=True),
        sa.Column("edited_transcript", sa.Text(), nullable=True),
        sa.Column("confidence_score", sa.Float(), nullable=True),
        sa.Column("low_confidence", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("uncertain_segments_json", sa.JSON(), nullable=True),
        sa.Column("extracted_json", sa.JSON(), nullable=True),
        sa.Column("duration_seconds", sa.Float(), nullable=True),
        sa.Column("processing_status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("error_code", sa.String(length=60), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["attachment_id"], ["ticket_attachments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["ticket_id"], ["tickets.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["voice_session_id"], ["voice_sessions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_voice_transcriptions_processing_status", "voice_transcriptions", ["processing_status"], unique=False)
    op.create_index("ix_voice_transcriptions_session", "voice_transcriptions", ["voice_session_id"], unique=False)
    op.create_index("ix_voice_transcriptions_ticket_id", "voice_transcriptions", ["ticket_id"], unique=False)
    op.create_index("ix_voice_transcriptions_user_created", "voice_transcriptions", ["user_id", "created_at"], unique=False)


def downgrade() -> None:
    op.drop_table("voice_transcriptions")
    op.drop_table("voice_sessions")
    with op.batch_alter_table("ticket_attachments") as batch_op:
        batch_op.drop_column("expires_at")
