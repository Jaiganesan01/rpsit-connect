"""Add intelligence, predictive analytics, asset registry, and workflow automation tables.

Revision ID: 0006_intelligence_automation
Revises: 0005_smart_routing
Create Date: 2026-12-29 01:30:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0006_intelligence_automation"
down_revision = "0005_smart_routing"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "assets",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("asset_code", sa.String(60), nullable=False, unique=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("category_id", sa.String(36), sa.ForeignKey("categories.id", ondelete="SET NULL"), nullable=True),
        sa.Column("location_id", sa.String(36), sa.ForeignKey("locations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("installation_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("operational_status", sa.String(30), nullable=False, server_default="active"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_assets_asset_code", "assets", ["asset_code"], unique=True)
    op.create_index("ix_assets_dept_status", "assets", ["department_id", "operational_status"])
    op.create_index("ix_assets_location", "assets", ["location_id"])

    op.create_table(
        "intelligence_settings",
        sa.Column("key", sa.String(40), primary_key=True),
        sa.Column("min_pattern_count", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("min_predictive_history_count", sa.Integer(), nullable=False, server_default="4"),
        sa.Column("anomaly_baseline_days", sa.Integer(), nullable=False, server_default="30"),
        sa.Column("anomaly_window_days", sa.Integer(), nullable=False, server_default="7"),
        sa.Column("anomaly_multiplier", sa.Float(), nullable=False, server_default="2.0"),
        sa.Column("duplicate_similarity_threshold", sa.Float(), nullable=False, server_default="0.45"),
        sa.Column("analysis_lookback_days", sa.Integer(), nullable=False, server_default="90"),
        sa.Column("scheduler_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("schedule_interval_minutes", sa.Integer(), nullable=False, server_default="60"),
        sa.Column("updated_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "analysis_runs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("run_type", sa.String(40), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="running"),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("period_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("records_analyzed", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("algorithm_version", sa.String(60), nullable=False),
        sa.Column("summary_json", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("triggered_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_analysis_runs_type_started", "analysis_runs", ["run_type", "started_at"])

    op.create_table(
        "complaint_patterns",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("pattern_key", sa.String(160), nullable=False, unique=True),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("pattern_type", sa.String(48), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category_id", sa.String(36), sa.ForeignKey("categories.id", ondelete="SET NULL"), nullable=True),
        sa.Column("location_id", sa.String(36), sa.ForeignKey("locations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("complaint_count", sa.Integer(), nullable=False),
        sa.Column("supporting_ticket_ids_json", sa.JSON(), nullable=False),
        sa.Column("supporting_ticket_numbers_json", sa.JSON(), nullable=False),
        sa.Column("similarity_basis", sa.Text(), nullable=False),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("period_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="detected"),
        sa.Column("last_run_id", sa.String(36), sa.ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_complaint_patterns_pattern_key", "complaint_patterns", ["pattern_key"], unique=True)
    op.create_index("ix_complaint_patterns_dept_status", "complaint_patterns", ["department_id", "status"])
    op.create_index("ix_complaint_patterns_location", "complaint_patterns", ["location_id"])

    op.create_table(
        "prediction_results",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("target_key", sa.String(160), nullable=False, unique=True),
        sa.Column("target_type", sa.String(40), nullable=False),
        sa.Column("target_label", sa.String(220), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category_id", sa.String(36), sa.ForeignKey("categories.id", ondelete="SET NULL"), nullable=True),
        sa.Column("location_id", sa.String(36), sa.ForeignKey("locations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("asset_id", sa.String(36), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("data_sufficiency", sa.String(24), nullable=False),
        sa.Column("risk_level", sa.String(24), nullable=False),
        sa.Column("historical_count", sa.Integer(), nullable=False),
        sa.Column("avg_interval_days", sa.Float(), nullable=True),
        sa.Column("predicted_window_days", sa.Float(), nullable=True),
        sa.Column("explanation_text", sa.Text(), nullable=False),
        sa.Column("evidence_ticket_ids_json", sa.JSON(), nullable=False),
        sa.Column("algorithm_version", sa.String(60), nullable=False),
        sa.Column("confidence_note", sa.Text(), nullable=False),
        sa.Column("last_run_id", sa.String(36), sa.ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_prediction_results_target_key", "prediction_results", ["target_key"], unique=True)
    op.create_index("ix_prediction_results_dept_risk", "prediction_results", ["department_id", "risk_level"])

    op.create_table(
        "anomaly_alerts",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("alert_key", sa.String(180), nullable=False, unique=True),
        sa.Column("anomaly_type", sa.String(48), nullable=False),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="SET NULL"), nullable=True),
        sa.Column("location_id", sa.String(36), sa.ForeignKey("locations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("observed_count", sa.Integer(), nullable=False),
        sa.Column("baseline_avg", sa.Float(), nullable=False),
        sa.Column("threshold_multiplier", sa.Float(), nullable=False),
        sa.Column("comparison_period", sa.String(160), nullable=False),
        sa.Column("severity", sa.String(20), nullable=False, server_default="medium"),
        sa.Column("explanation_text", sa.Text(), nullable=False),
        sa.Column("supporting_ticket_ids_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="open"),
        sa.Column("last_run_id", sa.String(36), sa.ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_anomaly_alerts_alert_key", "anomaly_alerts", ["alert_key"], unique=True)
    op.create_index("ix_anomaly_alerts_status_severity", "anomaly_alerts", ["status", "severity"])
    op.create_index("ix_anomaly_alerts_dept", "anomaly_alerts", ["department_id"])

    op.create_table(
        "duplicate_detection_results",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("pair_key", sa.String(80), nullable=False, unique=True),
        sa.Column("ticket_id", sa.String(36), sa.ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("similar_ticket_id", sa.String(36), sa.ForeignKey("tickets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("similarity_score", sa.Float(), nullable=False),
        sa.Column("similarity_reasons_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="pending_review"),
        sa.Column("last_run_id", sa.String(36), sa.ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_duplicate_detection_results_pair_key", "duplicate_detection_results", ["pair_key"], unique=True)
    op.create_index("ix_duplicate_det_dept_status", "duplicate_detection_results", ["department_id", "status"])

    op.create_table(
        "maintenance_recommendations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("rec_key", sa.String(180), nullable=False, unique=True),
        sa.Column("recommendation_type", sa.String(48), nullable=False),
        sa.Column("title", sa.String(220), nullable=False),
        sa.Column("department_id", sa.String(36), sa.ForeignKey("departments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("location_id", sa.String(36), sa.ForeignKey("locations.id", ondelete="SET NULL"), nullable=True),
        sa.Column("asset_id", sa.String(36), sa.ForeignKey("assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("suggested_priority", sa.String(20), nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("suggested_next_action", sa.Text(), nullable=False),
        sa.Column("evidence_ticket_ids_json", sa.JSON(), nullable=False),
        sa.Column("analysis_period", sa.String(160), nullable=False),
        sa.Column("status", sa.String(30), nullable=False, server_default="pending_review"),
        sa.Column("converted_ticket_id", sa.String(36), sa.ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("last_run_id", sa.String(36), sa.ForeignKey("analysis_runs.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewer_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_maintenance_recommendations_rec_key", "maintenance_recommendations", ["rec_key"], unique=True)
    op.create_index("ix_maint_rec_dept_status", "maintenance_recommendations", ["department_id", "status"])

    op.create_table(
        "automation_rules",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("rule_key", sa.String(80), nullable=False, unique=True),
        sa.Column("name", sa.String(140), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("trigger_event", sa.String(60), nullable=False),
        sa.Column("condition_json", sa.JSON(), nullable=False),
        sa.Column("action_type", sa.String(60), nullable=False),
        sa.Column("is_enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("requires_human_approval", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("max_retries", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("created_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("updated_by", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_automation_rules_rule_key", "automation_rules", ["rule_key"], unique=True)

    op.create_table(
        "automation_executions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("rule_id", sa.String(36), sa.ForeignKey("automation_rules.id", ondelete="CASCADE"), nullable=False),
        sa.Column("idempotency_key", sa.String(180), nullable=False),
        sa.Column("target_entity_type", sa.String(48), nullable=False),
        sa.Column("target_entity_id", sa.String(36), nullable=True),
        sa.Column("status", sa.String(24), nullable=False, server_default="pending"),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("result_json", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("executed_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("idempotency_key", name="uq_automation_exec_idempotency"),
    )
    op.create_index("ix_automation_exec_rule_status", "automation_executions", ["rule_id", "status"])


def downgrade() -> None:
    op.drop_index("ix_automation_exec_rule_status", table_name="automation_executions")
    op.drop_table("automation_executions")
    op.drop_index("ix_automation_rules_rule_key", table_name="automation_rules")
    op.drop_table("automation_rules")
    op.drop_index("ix_maint_rec_dept_status", table_name="maintenance_recommendations")
    op.drop_index("ix_maintenance_recommendations_rec_key", table_name="maintenance_recommendations")
    op.drop_table("maintenance_recommendations")
    op.drop_index("ix_duplicate_det_dept_status", table_name="duplicate_detection_results")
    op.drop_index("ix_duplicate_detection_results_pair_key", table_name="duplicate_detection_results")
    op.drop_table("duplicate_detection_results")
    op.drop_index("ix_anomaly_alerts_dept", table_name="anomaly_alerts")
    op.drop_index("ix_anomaly_alerts_status_severity", table_name="anomaly_alerts")
    op.drop_index("ix_anomaly_alerts_alert_key", table_name="anomaly_alerts")
    op.drop_table("anomaly_alerts")
    op.drop_index("ix_prediction_results_dept_risk", table_name="prediction_results")
    op.drop_index("ix_prediction_results_target_key", table_name="prediction_results")
    op.drop_table("prediction_results")
    op.drop_index("ix_complaint_patterns_location", table_name="complaint_patterns")
    op.drop_index("ix_complaint_patterns_dept_status", table_name="complaint_patterns")
    op.drop_index("ix_complaint_patterns_pattern_key", table_name="complaint_patterns")
    op.drop_table("complaint_patterns")
    op.drop_index("ix_analysis_runs_type_started", table_name="analysis_runs")
    op.drop_table("analysis_runs")
    op.drop_table("intelligence_settings")
    op.drop_index("ix_assets_location", table_name="assets")
    op.drop_index("ix_assets_dept_status", table_name="assets")
    op.drop_index("ix_assets_asset_code", table_name="assets")
    op.drop_table("assets")
