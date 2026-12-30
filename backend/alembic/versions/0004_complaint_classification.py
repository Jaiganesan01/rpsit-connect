"""Add complaint_classifications and classification_feedback tables.

Revision ID: 0004_complaint_classification
Revises: 0003_vision_analysis
Create Date: 2026-12-29 01:15:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_complaint_classification"
down_revision: Union[str, Sequence[str], None] = "0003_vision_analysis"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "complaint_classifications",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("ticket_id", sa.String(length=36), nullable=True),
        sa.Column("voice_transcription_id", sa.String(length=36), nullable=True),
        sa.Column("vision_analysis_ids_json", sa.JSON(), nullable=True),
        sa.Column("input_sources_json", sa.JSON(), nullable=False),
        sa.Column("input_language", sa.String(length=20), nullable=False, server_default="uncertain"),
        sa.Column("original_text", sa.Text(), nullable=False, server_default=""),
        sa.Column("original_voice_transcript", sa.Text(), nullable=True),
        sa.Column("original_vision_summary", sa.Text(), nullable=True),
        sa.Column("location_context", sa.String(length=255), nullable=True),
        sa.Column("provider", sa.String(length=40), nullable=False),
        sa.Column("model", sa.String(length=80), nullable=False),
        sa.Column("classification_status", sa.String(length=36), nullable=False, server_default="pending"),
        sa.Column(
            "confidence_level",
            sa.String(length=32),
            nullable=False,
            server_default="insufficient_information",
        ),
        sa.Column("safety_flag", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("safety_note", sa.Text(), nullable=True),
        sa.Column("suggested_title", sa.String(length=200), nullable=True),
        sa.Column("suggested_summary", sa.Text(), nullable=True),
        sa.Column("suggested_department_id", sa.String(length=36), nullable=True),
        sa.Column("suggested_category_id", sa.String(length=36), nullable=True),
        sa.Column("suggested_subcategory_id", sa.String(length=36), nullable=True),
        sa.Column("suggested_priority", sa.String(length=20), nullable=True),
        sa.Column("priority_reason", sa.Text(), nullable=True),
        sa.Column("missing_information_json", sa.JSON(), nullable=True),
        sa.Column("follow_up_questions_json", sa.JSON(), nullable=True),
        sa.Column("uncertainties_json", sa.JSON(), nullable=True),
        sa.Column("contradictions_json", sa.JSON(), nullable=True),
        sa.Column("review_status", sa.String(length=24), nullable=False, server_default="pending"),
        sa.Column("confirmed_title", sa.String(length=200), nullable=True),
        sa.Column("confirmed_summary", sa.Text(), nullable=True),
        sa.Column("confirmed_department_id", sa.String(length=36), nullable=True),
        sa.Column("confirmed_category_id", sa.String(length=36), nullable=True),
        sa.Column("confirmed_subcategory_id", sa.String(length=36), nullable=True),
        sa.Column("confirmed_priority", sa.String(length=20), nullable=True),
        sa.Column("reviewer_id", sa.String(length=36), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("correction_reason", sa.Text(), nullable=True),
        sa.Column("error_code", sa.String(length=60), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["confirmed_category_id"], ["categories.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["confirmed_department_id"], ["departments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["confirmed_subcategory_id"], ["categories.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["reviewer_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["suggested_category_id"], ["categories.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["suggested_department_id"], ["departments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["suggested_subcategory_id"], ["categories.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["ticket_id"], ["tickets.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["voice_transcription_id"], ["voice_transcriptions.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_classifications_status_conf", "complaint_classifications", ["classification_status", "confidence_level"], unique=False)
    op.create_index("ix_classifications_ticket_id", "complaint_classifications", ["ticket_id"], unique=False)
    op.create_index("ix_classifications_user_created", "complaint_classifications", ["user_id", "created_at"], unique=False)

    op.create_table(
        "classification_feedback",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("classification_id", sa.String(length=36), nullable=False),
        sa.Column("submitted_by", sa.String(length=36), nullable=False),
        sa.Column("was_accurate", sa.Boolean(), nullable=False),
        sa.Column("error_type", sa.String(length=50), nullable=True),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["classification_id"], ["complaint_classifications.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["submitted_by"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_classification_feedback_class_id", "classification_feedback", ["classification_id"], unique=False)


def downgrade() -> None:
    op.drop_table("classification_feedback")
    op.drop_table("complaint_classifications")
