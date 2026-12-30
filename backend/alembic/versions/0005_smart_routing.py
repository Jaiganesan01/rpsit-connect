"""Add smart routing, technician skills, availability, and recommendation tables.

Revision ID: 0005_smart_routing
Revises: 0004_complaint_classification
Create Date: 2026-12-29 01:28:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_smart_routing"
down_revision: Union[str, Sequence[str], None] = "0004_complaint_classification"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "technician_skills",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("department_id", sa.String(length=36), nullable=False),
        sa.Column("category_id", sa.String(length=36), nullable=True),
        sa.Column("skill_code", sa.String(length=60), nullable=False),
        sa.Column("skill_name", sa.String(length=120), nullable=False),
        sa.Column("proficiency_level", sa.String(length=20), nullable=False, server_default="intermediate"),
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["category_id"], ["categories.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["department_id"], ["departments.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "department_id", "skill_code", name="uq_tech_dept_skill"),
    )
    op.create_index("ix_tech_skills_dept_active", "technician_skills", ["department_id", "is_active"], unique=False)
    op.create_index("ix_technician_skills_user_id", "technician_skills", ["user_id"], unique=False)

    op.create_table(
        "technician_availability",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("availability_status", sa.String(length=24), nullable=False, server_default="unknown"),
        sa.Column("shift_label", sa.String(length=80), nullable=True),
        sa.Column("available_from", sa.DateTime(timezone=True), nullable=True),
        sa.Column("available_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_routing_eligible", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("max_active_tickets", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("updated_by", sa.String(length=36), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )
    op.create_index("ix_technician_availability_user_id", "technician_availability", ["user_id"], unique=True)

    op.create_table(
        "routing_configurations",
        sa.Column("key", sa.String(length=60), nullable=False),
        sa.Column("weights_json", sa.JSON(), nullable=False),
        sa.Column("auto_assign_enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("updated_by", sa.String(length=36), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("key"),
    )

    op.create_table(
        "routing_recommendations",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("ticket_id", sa.String(length=36), nullable=False),
        sa.Column("classification_id", sa.String(length=36), nullable=True),
        sa.Column("recommended_department_id", sa.String(length=36), nullable=True),
        sa.Column("confirmed_department_id", sa.String(length=36), nullable=True),
        sa.Column("department_reason", sa.Text(), nullable=False),
        sa.Column("routing_status", sa.String(length=32), nullable=False, server_default="pending_department"),
        sa.Column("exception_reason", sa.Text(), nullable=True),
        sa.Column("algorithm_version", sa.String(length=40), nullable=False, server_default="deterministic-explainable-v1"),
        sa.Column("scoring_weights_json", sa.JSON(), nullable=False),
        sa.Column("requires_human_approval", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("selected_technician_id", sa.String(length=36), nullable=True),
        sa.Column("reviewer_id", sa.String(length=36), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["classification_id"], ["complaint_classifications.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["confirmed_department_id"], ["departments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["recommended_department_id"], ["departments.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["reviewer_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["selected_technician_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["ticket_id"], ["tickets.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_routing_recs_dept_status", "routing_recommendations", ["recommended_department_id", "routing_status"], unique=False)
    op.create_index("ix_routing_recs_ticket_status", "routing_recommendations", ["ticket_id", "routing_status"], unique=False)
    op.create_index("ix_routing_recommendations_routing_status", "routing_recommendations", ["routing_status"], unique=False)
    op.create_index("ix_routing_recommendations_ticket_id", "routing_recommendations", ["ticket_id"], unique=False)

    op.create_table(
        "routing_recommendation_candidates",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("recommendation_id", sa.String(length=36), nullable=False),
        sa.Column("technician_id", sa.String(length=36), nullable=False),
        sa.Column("rank_order", sa.Integer(), nullable=False),
        sa.Column("is_eligible", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("score_points", sa.Float(), nullable=True),
        sa.Column("score_breakdown_json", sa.JSON(), nullable=False),
        sa.Column("matched_skills_json", sa.JSON(), nullable=False),
        sa.Column("active_workload_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_active_tickets", sa.Integer(), nullable=True),
        sa.Column("availability_status", sa.String(length=24), nullable=False, server_default="unknown"),
        sa.Column("sla_urgency_flag", sa.String(length=24), nullable=False, server_default="not_configured"),
        sa.Column("historical_resolved_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("explanation_text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["recommendation_id"], ["routing_recommendations.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["technician_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("recommendation_id", "technician_id", name="uq_routing_rec_candidate"),
    )
    op.create_index(
        "ix_routing_recommendation_candidates_recommendation_id",
        "routing_recommendation_candidates",
        ["recommendation_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_table("routing_recommendation_candidates")
    op.drop_table("routing_recommendations")
    op.drop_table("routing_configurations")
    op.drop_table("technician_availability")
    op.drop_table("technician_skills")
