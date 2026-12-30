"""Add image_analyses table for AI vision complaint analysis.

Revision ID: 0003_vision_analysis
Revises: 0002_voice_processing
Create Date: 2026-12-29 01:05:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_vision_analysis"
down_revision: Union[str, Sequence[str], None] = "0002_voice_processing"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "image_analyses",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("attachment_id", sa.String(length=36), nullable=True),
        sa.Column("ticket_id", sa.String(length=36), nullable=True),
        sa.Column("voice_transcription_id", sa.String(length=36), nullable=True),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("model", sa.String(length=80), nullable=False),
        sa.Column("analysis_status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("image_quality", sa.String(length=24), nullable=True),
        sa.Column("image_width", sa.Integer(), nullable=True),
        sa.Column("image_height", sa.Integer(), nullable=True),
        sa.Column("detected_objects_json", sa.JSON(), nullable=True),
        sa.Column("visible_issue", sa.String(length=255), nullable=True),
        sa.Column("issue_description", sa.Text(), nullable=True),
        sa.Column("edited_description", sa.Text(), nullable=True),
        sa.Column("suggested_department_id", sa.String(length=36), nullable=True),
        sa.Column("suggested_category_id", sa.String(length=36), nullable=True),
        sa.Column("suggested_priority", sa.String(length=20), nullable=True),
        sa.Column("confidence", sa.Float(), nullable=True),
        sa.Column("limitations_json", sa.JSON(), nullable=True),
        sa.Column("multimodal_merge_json", sa.JSON(), nullable=True),
        sa.Column("error_code", sa.String(length=60), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("user_confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["attachment_id"], ["ticket_attachments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["suggested_category_id"], ["categories.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["suggested_department_id"], ["departments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["ticket_id"], ["tickets.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["voice_transcription_id"], ["voice_transcriptions.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_image_analyses_analysis_status", "image_analyses", ["analysis_status"], unique=False)
    op.create_index("ix_image_analyses_attachment_id", "image_analyses", ["attachment_id"], unique=False)
    op.create_index("ix_image_analyses_expires_at", "image_analyses", ["expires_at"], unique=False)
    op.create_index("ix_image_analyses_ticket_id", "image_analyses", ["ticket_id"], unique=False)
    op.create_index("ix_image_analyses_user_created", "image_analyses", ["user_id", "created_at"], unique=False)


def downgrade() -> None:
    op.drop_table("image_analyses")
