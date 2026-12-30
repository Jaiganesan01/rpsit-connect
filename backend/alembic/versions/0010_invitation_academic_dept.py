"""Add academic_department to invitations table for UG/PG faculty and HOD invites.

Revision ID: 0010_invitation_academic_dept
Revises: 0009_duty_alerts
Create Date: 2026-12-30 08:20:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0010_invitation_academic_dept"
down_revision = "0009_duty_alerts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("invitations", sa.Column("academic_department", sa.String(120), nullable=True))


def downgrade() -> None:
    op.drop_column("invitations", "academic_department")
