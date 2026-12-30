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


class Asset(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Optional configurable campus asset registry (never populated with invented records)."""

    __tablename__ = "assets"
    __table_args__ = (
        Index("ix_assets_dept_status", "department_id", "operational_status"),
        Index("ix_assets_location", "location_id"),
    )

    asset_code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False
    )
    category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    location_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("locations.id", ondelete="SET NULL"), nullable=True
    )
    installation_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    operational_status: Mapped[str] = mapped_column(String(30), default="active", nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class IntelligenceSetting(Base):
    """Configurable thresholds and scheduling settings (never hardcoded official policy)."""

    __tablename__ = "intelligence_settings"

    key: Mapped[str] = mapped_column(String(40), primary_key=True, default="default")
    min_pattern_count: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    min_predictive_history_count: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    anomaly_baseline_days: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    anomaly_window_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    anomaly_multiplier: Mapped[float] = mapped_column(Float, default=2.0, nullable=False)
    duplicate_similarity_threshold: Mapped[float] = mapped_column(Float, default=0.45, nullable=False)
    analysis_lookback_days: Mapped[int] = mapped_column(Integer, default=90, nullable=False)
    scheduler_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    schedule_interval_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    updated_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class AnalysisRun(Base, UUIDPrimaryKeyMixin):
    """Tracks each executed intelligence or SLA monitoring run."""

    __tablename__ = "analysis_runs"
    __table_args__ = (Index("ix_analysis_runs_type_started", "run_type", "started_at"),)

    run_type: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="running", nullable=False)
    period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    records_analyzed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    algorithm_version: Mapped[str] = mapped_column(String(60), nullable=False)
    summary_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    triggered_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ComplaintPattern(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Recurring complaint cluster detected from structured metadata and text similarity."""

    __tablename__ = "complaint_patterns"
    __table_args__ = (
        Index("ix_complaint_patterns_dept_status", "department_id", "status"),
        Index("ix_complaint_patterns_location", "location_id"),
    )

    pattern_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    pattern_type: Mapped[str] = mapped_column(String(48), nullable=False)
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False
    )
    category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    location_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("locations.id", ondelete="SET NULL"), nullable=True
    )
    complaint_count: Mapped[int] = mapped_column(Integer, nullable=False)
    supporting_ticket_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    supporting_ticket_numbers_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    similarity_basis: Mapped[str] = mapped_column(Text, nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="detected", nullable=False)
    last_run_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    review_notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class PredictionResult(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Explainable statistical maintenance risk estimate (never fabricates accuracy or confidence)."""

    __tablename__ = "prediction_results"
    __table_args__ = (
        Index("ix_prediction_results_dept_risk", "department_id", "risk_level"),
    )

    target_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False, index=True)
    target_type: Mapped[str] = mapped_column(String(40), nullable=False)
    target_label: Mapped[str] = mapped_column(String(220), nullable=False)
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False
    )
    category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    location_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("locations.id", ondelete="SET NULL"), nullable=True
    )
    asset_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    data_sufficiency: Mapped[str] = mapped_column(String(24), nullable=False)
    risk_level: Mapped[str] = mapped_column(String(24), nullable=False)
    historical_count: Mapped[int] = mapped_column(Integer, nullable=False)
    avg_interval_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    predicted_window_days: Mapped[float | None] = mapped_column(Float, nullable=True)
    explanation_text: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_ticket_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    algorithm_version: Mapped[str] = mapped_column(String(60), nullable=False)
    confidence_note: Mapped[str] = mapped_column(Text, nullable=False)
    last_run_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True
    )


class AnomalyAlert(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Unusual complaint volume, location, workload, or overdue spikes."""

    __tablename__ = "anomaly_alerts"
    __table_args__ = (
        Index("ix_anomaly_alerts_status_severity", "status", "severity"),
        Index("ix_anomaly_alerts_dept", "department_id"),
    )

    alert_key: Mapped[str] = mapped_column(String(180), unique=True, nullable=False, index=True)
    anomaly_type: Mapped[str] = mapped_column(String(48), nullable=False)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    department_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    location_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("locations.id", ondelete="SET NULL"), nullable=True
    )
    observed_count: Mapped[int] = mapped_column(Integer, nullable=False)
    baseline_avg: Mapped[float] = mapped_column(Float, nullable=False)
    threshold_multiplier: Mapped[float] = mapped_column(Float, nullable=False)
    comparison_period: Mapped[str] = mapped_column(String(160), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), default="medium", nullable=False)
    explanation_text: Mapped[str] = mapped_column(Text, nullable=False)
    supporting_ticket_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False)
    last_run_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class DuplicateDetectionResult(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Non-destructive potential duplicate pairs for human review (never auto-merged or deleted)."""

    __tablename__ = "duplicate_detection_results"
    __table_args__ = (
        Index("ix_duplicate_det_dept_status", "department_id", "status"),
    )

    pair_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    ticket_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False
    )
    similar_ticket_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False
    )
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False
    )
    similarity_score: Mapped[float] = mapped_column(Float, nullable=False)
    similarity_reasons_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending_review", nullable=False)
    last_run_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class MaintenanceRecommendation(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Smart preventive maintenance recommendation requiring authorized human approval."""

    __tablename__ = "maintenance_recommendations"
    __table_args__ = (
        Index("ix_maint_rec_dept_status", "department_id", "status"),
    )

    rec_key: Mapped[str] = mapped_column(String(180), unique=True, nullable=False, index=True)
    recommendation_type: Mapped[str] = mapped_column(String(48), nullable=False)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="CASCADE"), nullable=False
    )
    location_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("locations.id", ondelete="SET NULL"), nullable=True
    )
    asset_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("assets.id", ondelete="SET NULL"), nullable=True
    )
    suggested_priority: Mapped[str | None] = mapped_column(String(20), nullable=True)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_next_action: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_ticket_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    analysis_period: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="pending_review", nullable=False)
    converted_ticket_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True
    )
    last_run_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True
    )
    reviewer_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class AutomationRule(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Configurable low-risk workflow automation rule (never closes/resolves complaints)."""

    __tablename__ = "automation_rules"

    rule_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    trigger_event: Mapped[str] = mapped_column(String(60), nullable=False)
    condition_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    action_type: Mapped[str] = mapped_column(String(60), nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    requires_human_approval: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    max_retries: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    created_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    updated_by: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class AutomationExecution(Base, UUIDPrimaryKeyMixin):
    """Idempotent execution audit log for workflow automation rules."""

    __tablename__ = "automation_executions"
    __table_args__ = (
        UniqueConstraint("idempotency_key", name="uq_automation_exec_idempotency"),
        Index("ix_automation_exec_rule_status", "rule_id", "status"),
    )

    rule_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("automation_rules.id", ondelete="CASCADE"), nullable=False
    )
    idempotency_key: Mapped[str] = mapped_column(String(180), nullable=False)
    target_entity_type: Mapped[str] = mapped_column(String(48), nullable=False)
    target_entity_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    attempt_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    result_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
