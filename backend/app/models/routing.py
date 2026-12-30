from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class TechnicianSkill(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Admin-verified technician expertise mapped strictly to active departments/categories."""

    __tablename__ = "technician_skills"
    __table_args__ = (
        UniqueConstraint("user_id", "department_id", "skill_code", name="uq_tech_dept_skill"),
        Index("ix_tech_skills_dept_active", "department_id", "is_active"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False
    )
    category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    skill_code: Mapped[str] = mapped_column(String(60), nullable=False)
    skill_name: Mapped[str] = mapped_column(String(120), nullable=False)
    proficiency_level: Mapped[str] = mapped_column(String(20), default="intermediate", nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class TechnicianAvailability(Base, UUIDPrimaryKeyMixin):
    """Optional verified availability/shift/capacity record. Absence means 'unknown'."""

    __tablename__ = "technician_availability"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True
    )
    availability_status: Mapped[str] = mapped_column(String(24), default="unknown", nullable=False)
    shift_label: Mapped[str | None] = mapped_column(String(80), nullable=True)
    available_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    available_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_routing_eligible: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    max_active_tickets: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class RoutingConfiguration(Base):
    """Configurable routing weights and approval policy (never treated as hardcoded official policy)."""

    __tablename__ = "routing_configurations"

    key: Mapped[str] = mapped_column(String(60), primary_key=True, default="default")
    weights_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    auto_assign_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class RoutingRecommendation(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Explainable routing recommendation linking classification, department confirmation, and final decision."""

    __tablename__ = "routing_recommendations"
    __table_args__ = (
        Index("ix_routing_recs_ticket_status", "ticket_id", "routing_status"),
        Index("ix_routing_recs_dept_status", "recommended_department_id", "routing_status"),
    )

    ticket_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    classification_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("complaint_classifications.id", ondelete="SET NULL"), nullable=True
    )
    recommended_department_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_department_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    department_reason: Mapped[str] = mapped_column(Text, nullable=False)
    routing_status: Mapped[str] = mapped_column(String(32), default="pending_department", nullable=False, index=True)
    exception_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    algorithm_version: Mapped[str] = mapped_column(String(40), default="deterministic-explainable-v1", nullable=False)
    scoring_weights_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    requires_human_approval: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    selected_technician_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewer_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class RoutingRecommendationCandidate(Base, UUIDPrimaryKeyMixin):
    """Per-technician explainable ranking details for a routing recommendation."""

    __tablename__ = "routing_recommendation_candidates"
    __table_args__ = (
        UniqueConstraint("recommendation_id", "technician_id", name="uq_routing_rec_candidate"),
    )

    recommendation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("routing_recommendations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    technician_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    rank_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_eligible: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    score_points: Mapped[float | None] = mapped_column(Float, nullable=True)
    score_breakdown_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    matched_skills_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    active_workload_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_active_tickets: Mapped[int | None] = mapped_column(Integer, nullable=True)
    availability_status: Mapped[str] = mapped_column(String(24), default="unknown", nullable=False)
    sla_urgency_flag: Mapped[str] = mapped_column(String(24), default="not_configured", nullable=False)
    historical_resolved_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    explanation_text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )


class DutyAlertDispatch(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Tracks mobile SMS alerts, 3-minute missed-call escalations, and Principal fallback."""

    __tablename__ = "duty_alert_dispatches"
    __table_args__ = (
        Index("ix_duty_alerts_missed_due", "missed_call_status", "response_deadline_at"),
    )

    ticket_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False, index=True
    )
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    target_phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    sms_status: Mapped[str] = mapped_column(String(24), default="skipped", nullable=False)
    sms_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    response_deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    missed_call_status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    missed_call_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    missed_call_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    fallback_triggered: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    escalated_to_user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
