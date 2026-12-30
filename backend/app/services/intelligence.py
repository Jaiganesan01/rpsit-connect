from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models.auth import Role, User, UserRole
from app.models.intelligence import (
    AnalysisRun,
    AnomalyAlert,
    Asset,
    AutomationExecution,
    AutomationRule,
    ComplaintPattern,
    DuplicateDetectionResult,
    IntelligenceSetting,
    MaintenanceRecommendation,
    PredictionResult,
)
from app.models.master_data import Category, Department, Location
from app.models.tickets import Ticket
from app.services.notifications import emit_notification
from app.services.routing import build_routing_recommendation

ALGORITHM_VERSION = "statistical-explainable-v1"

STOP_WORDS = frozenset(
    {
        "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
        "not", "have", "has", "been", "our", "your", "there", "very", "into", "please",
        "issue", "problem", "complaint", "report", "room", "block", "floor", "near",
        "enga", "inga", "iruku", "aagala", "pannunga", "la", "in", "on", "at", "to", "of", "is",
    }
)

OPEN_STATUSES = ("submitted", "ai_classified", "pending_assignment", "assigned", "in_progress", "reopened")

ALLOWED_AUTOMATION_ACTIONS = frozenset(
    {
        "trigger_routing_recommendation",
        "sla_breach_alert",
        "pending_assignment_reminder",
        "detect_duplicates",
        "refresh_intelligence_insights",
    }
)


def _ensure_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _tokenize(text: str) -> set[str]:
    tokens = re.findall(r"[a-zA-Z0-9\u0B80-\u0BFF]{3,}", text.lower())
    return {t for t in tokens if t not in STOP_WORDS}


def _jaccard_similarity(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    union = a | b
    return len(a & b) / len(union) if union else 0.0


def get_intelligence_settings(db: Session) -> IntelligenceSetting:
    cfg = db.get(IntelligenceSetting, "default")
    if cfg is None:
        cfg = IntelligenceSetting(key="default")
        db.add(cfg)
        db.flush()
    return cfg


class ComplaintPatternAnalyzer:
    """Groups recurring complaints using structured metadata and text token similarity."""

    @staticmethod
    def analyze(db: Session, *, cfg: IntelligenceSetting, run_id: str, now: datetime) -> int:
        period_start = now - timedelta(days=cfg.analysis_lookback_days)
        tickets = db.scalars(
            select(Ticket).where(Ticket.created_at >= period_start).order_by(Ticket.created_at.asc())
        ).all()

        # Group by (department_id, category_id, location_id) for recurring location issues
        loc_cat_groups: dict[tuple[str, str, str], list[Ticket]] = defaultdict(list)
        dept_cat_groups: dict[tuple[str, str], list[Ticket]] = defaultdict(list)
        for t in tickets:
            dept_cat_groups[(t.department_id, t.category_id)].append(t)
            if t.location_id:
                loc_cat_groups[(t.department_id, t.category_id, t.location_id)].append(t)

        upserted = 0

        def _upsert_pattern(
            pattern_key: str,
            pattern_type: str,
            dept_id: str,
            cat_id: str | None,
            loc_id: str | None,
            group_tickets: list[Ticket],
            title: str,
            basis: str,
        ) -> None:
            nonlocal upserted
            t_ids = [t.id for t in group_tickets]
            t_nums = [t.ticket_number for t in group_tickets]
            p_start = min(_ensure_utc(t.created_at) for t in group_tickets)
            p_end = max(_ensure_utc(t.created_at) for t in group_tickets)

            existing = db.scalar(
                select(ComplaintPattern).where(ComplaintPattern.pattern_key == pattern_key)
            )
            if existing is None:
                db.add(
                    ComplaintPattern(
                        pattern_key=pattern_key,
                        title=title,
                        pattern_type=pattern_type,
                        department_id=dept_id,
                        category_id=cat_id,
                        location_id=loc_id,
                        complaint_count=len(group_tickets),
                        supporting_ticket_ids_json=t_ids,
                        supporting_ticket_numbers_json=t_nums,
                        similarity_basis=basis,
                        period_start=p_start,
                        period_end=p_end,
                        status="detected",
                        last_run_id=run_id,
                    )
                )
            else:
                existing.title = title
                existing.complaint_count = len(group_tickets)
                existing.supporting_ticket_ids_json = t_ids
                existing.supporting_ticket_numbers_json = t_nums
                existing.similarity_basis = basis
                existing.period_start = p_start
                existing.period_end = p_end
                existing.last_run_id = run_id
            upserted += 1

        for (dept_id, cat_id, loc_id), group in loc_cat_groups.items():
            if len(group) < cfg.min_pattern_count:
                continue
            cat = db.get(Category, cat_id)
            loc = db.get(Location, loc_id)
            cat_name = cat.name if cat else "Category"
            loc_name = loc.full_path if loc else "Verified Location"
            _upsert_pattern(
                pattern_key=f"loc_cat:{dept_id}:{cat_id}:{loc_id}",
                pattern_type="recurring_location_category",
                dept_id=dept_id,
                cat_id=cat_id,
                loc_id=loc_id,
                group_tickets=group,
                title=f"Recurring {cat_name} issues at {loc_name}",
                basis=f"Grouped by identical department, category ({cat_name}), and verified location ({loc_name}) within {cfg.analysis_lookback_days} days.",
            )

        for (dept_id, cat_id), group in dept_cat_groups.items():
            if len(group) < cfg.min_pattern_count:
                continue
            # Require either multiple tickets or text similarity confirmation
            token_sets = [_tokenize(f"{t.title} {t.description}") for t in group]
            similar_pairs = 0
            for i in range(len(token_sets)):
                for j in range(i + 1, len(token_sets)):
                    if _jaccard_similarity(token_sets[i], token_sets[j]) >= 0.2:
                        similar_pairs += 1
            cat = db.get(Category, cat_id)
            dept = db.get(Department, dept_id)
            cat_name = cat.name if cat else "Category"
            dept_name = dept.name if dept else "Department"
            basis = (
                f"Grouped by department ({dept_name}) and category ({cat_name}); {similar_pairs} text-similar pair(s) found."
                if similar_pairs > 0
                else f"Grouped by repeated category ({cat_name}) in department ({dept_name}) over {cfg.analysis_lookback_days} days."
            )
            _upsert_pattern(
                pattern_key=f"dept_cat:{dept_id}:{cat_id}",
                pattern_type="text_similarity_cluster" if similar_pairs > 0 else "recurring_department_category",
                dept_id=dept_id,
                cat_id=cat_id,
                loc_id=None,
                group_tickets=group,
                title=f"Repeated {cat_name} complaints in {dept_name}",
                basis=basis,
            )

        return upserted


class LocationInsightService:
    """Computes location-based complaint insights solely from verified DB location nodes."""

    @staticmethod
    def build_insights(
        db: Session,
        *,
        cfg: IntelligenceSetting,
        allowed_dept_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        period_start = utcnow() - timedelta(days=cfg.analysis_lookback_days)
        stmt = select(Ticket).where(
            Ticket.created_at >= period_start,
            Ticket.location_id.is_not(None),
        )
        if allowed_dept_ids is not None:
            stmt = stmt.where(Ticket.department_id.in_(allowed_dept_ids or ["__none__"]))
        tickets = db.scalars(stmt).all()

        configured_locations_count = db.scalar(
            select(func.count(Location.id)).where(Location.is_active.is_(True))
        ) or 0

        if configured_locations_count == 0 or not tickets:
            return {
                "analysis_period_days": cfg.analysis_lookback_days,
                "configured_locations_count": int(configured_locations_count),
                "total_location_linked_tickets": len(tickets),
                "data_status": "insufficient_data",
                "message": "Insufficient verified location-linked complaint data to identify hotspot locations.",
                "locations": [],
            }

        by_location: dict[str, list[Ticket]] = defaultdict(list)
        for t in tickets:
            if t.location_id:
                by_location[t.location_id].append(t)

        items = []
        for loc_id, group in by_location.items():
            loc = db.get(Location, loc_id)
            if loc is None:
                continue
            cat_counts: dict[str, int] = defaultdict(int)
            dept_counts: dict[str, int] = defaultdict(int)
            for t in group:
                cat_counts[t.category_id] += 1
                dept_counts[t.department_id] += 1

            top_cat_id = max(cat_counts, key=cat_counts.get)
            top_cat = db.get(Category, top_cat_id)
            top_dept_id = max(dept_counts, key=dept_counts.get)
            top_dept = db.get(Department, top_dept_id)
            sufficient = len(group) >= cfg.min_pattern_count

            items.append(
                {
                    "location_id": loc.id,
                    "location_code": loc.code,
                    "location_name": loc.name,
                    "full_path": loc.full_path,
                    "location_type": loc.location_type,
                    "complaint_count": len(group),
                    "open_count": sum(1 for t in group if t.status in OPEN_STATUSES),
                    "top_category_name": top_cat.name if top_cat else None,
                    "top_department_name": top_dept.name if top_dept else None,
                    "distinct_departments_affected": len(dept_counts),
                    "data_sufficiency": "sufficient" if sufficient else "insufficient_data",
                    "flag": "recurring_hotspot" if sufficient else "insufficient_data",
                }
            )

        items.sort(key=lambda x: x["complaint_count"], reverse=True)
        return {
            "analysis_period_days": cfg.analysis_lookback_days,
            "configured_locations_count": int(configured_locations_count),
            "total_location_linked_tickets": len(tickets),
            "data_status": "sufficient" if any(i["data_sufficiency"] == "sufficient" for i in items) else "insufficient_data",
            "message": None,
            "locations": items,
        }


class PredictiveMaintenanceService:
    """Explainable statistical inter-arrival estimation; never fabricates predictions or accuracy."""

    @staticmethod
    def analyze(db: Session, *, cfg: IntelligenceSetting, run_id: str, now: datetime) -> int:
        period_start = now - timedelta(days=max(cfg.analysis_lookback_days, 180))
        tickets = db.scalars(
            select(Ticket).where(Ticket.created_at >= period_start).order_by(Ticket.created_at.asc())
        ).all()

        groups: dict[tuple[str, str, str | None], list[Ticket]] = defaultdict(list)
        for t in tickets:
            groups[(t.department_id, t.category_id, t.location_id)].append(t)

        # Also evaluate configured active assets matched by (dept, category, location)
        assets = db.scalars(select(Asset).where(Asset.is_active.is_(True))).all()
        upserted = 0

        def _upsert_prediction(
            target_key: str,
            target_type: str,
            target_label: str,
            dept_id: str,
            cat_id: str | None,
            loc_id: str | None,
            asset_id: str | None,
            group: list[Ticket],
        ) -> None:
            nonlocal upserted
            count = len(group)
            evidence_ids = [t.id for t in group]

            if count < cfg.min_predictive_history_count:
                data_suff = "insufficient"
                risk_level = "insufficient_data"
                avg_interval = None
                pred_window = None
                explanation = (
                    f"Insufficient historical data for reliable prediction "
                    f"({count} complaint(s) observed; minimum {cfg.min_predictive_history_count} required)."
                )
                confidence_note = "Not calibrated — insufficient historical observations."
            else:
                sorted_times = sorted(_ensure_utc(t.created_at) for t in group)
                intervals = [
                    max(0.1, (sorted_times[i] - sorted_times[i - 1]).total_seconds() / 86400.0)
                    for i in range(1, len(sorted_times))
                ]
                avg_interval = round(sum(intervals) / len(intervals), 2)
                pred_window = round(avg_interval, 1)
                if avg_interval <= 7.0:
                    risk_level = "high"
                elif avg_interval <= 21.0:
                    risk_level = "medium"
                else:
                    risk_level = "low"
                data_suff = "sufficient"
                explanation = (
                    f"Observed {count} complaints with an average inter-arrival interval of "
                    f"{avg_interval} days. Statistical estimate suggests reviewing maintenance "
                    f"within approximately {pred_window} days."
                )
                confidence_note = (
                    "Statistical inter-arrival estimate (uncalibrated heuristic — requires human review). "
                    "Does not automatically declare any asset defective."
                )

            existing = db.scalar(
                select(PredictionResult).where(PredictionResult.target_key == target_key)
            )
            if existing is None:
                db.add(
                    PredictionResult(
                        target_key=target_key,
                        target_type=target_type,
                        target_label=target_label,
                        department_id=dept_id,
                        category_id=cat_id,
                        location_id=loc_id,
                        asset_id=asset_id,
                        data_sufficiency=data_suff,
                        risk_level=risk_level,
                        historical_count=count,
                        avg_interval_days=avg_interval,
                        predicted_window_days=pred_window,
                        explanation_text=explanation,
                        evidence_ticket_ids_json=evidence_ids,
                        algorithm_version=ALGORITHM_VERSION,
                        confidence_note=confidence_note,
                        last_run_id=run_id,
                    )
                )
            else:
                existing.target_label = target_label
                existing.data_sufficiency = data_suff
                existing.risk_level = risk_level
                existing.historical_count = count
                existing.avg_interval_days = avg_interval
                existing.predicted_window_days = pred_window
                existing.explanation_text = explanation
                existing.evidence_ticket_ids_json = evidence_ids
                existing.confidence_note = confidence_note
                existing.last_run_id = run_id
            upserted += 1

        for (dept_id, cat_id, loc_id), group in groups.items():
            dept = db.get(Department, dept_id)
            cat = db.get(Category, cat_id)
            loc = db.get(Location, loc_id) if loc_id else None
            label = f"{cat.name if cat else 'Category'} — {loc.full_path if loc else (dept.name if dept else 'Department')}"
            _upsert_prediction(
                target_key=f"loc_cat:{dept_id}:{cat_id}:{loc_id or 'all'}",
                target_type="location_category" if loc_id else "department_category",
                target_label=label,
                dept_id=dept_id,
                cat_id=cat_id,
                loc_id=loc_id,
                asset_id=None,
                group=group,
            )

        for asset in assets:
            matched = [
                t for t in tickets
                if t.department_id == asset.department_id
                and (asset.category_id is None or t.category_id == asset.category_id)
                and (asset.location_id is None or t.location_id == asset.location_id)
            ]
            _upsert_prediction(
                target_key=f"asset:{asset.id}",
                target_type="asset",
                target_label=f"Asset {asset.asset_code}: {asset.name}",
                dept_id=asset.department_id,
                cat_id=asset.category_id,
                loc_id=asset.location_id,
                asset_id=asset.id,
                group=matched,
            )

        return upserted


class AnomalyDetectionService:
    """Detects unusual spikes compared to historical baseline windows with configurable thresholds."""

    @staticmethod
    def analyze(db: Session, *, cfg: IntelligenceSetting, run_id: str, now: datetime) -> int:
        window_days = max(1, cfg.anomaly_window_days)
        baseline_days = max(window_days, cfg.anomaly_baseline_days)
        recent_start = now - timedelta(days=window_days)
        baseline_start = recent_start - timedelta(days=baseline_days)
        window_factor = baseline_days / float(window_days)

        recent_tickets = db.scalars(select(Ticket).where(Ticket.created_at >= recent_start)).all()
        baseline_tickets = db.scalars(
            select(Ticket).where(Ticket.created_at >= baseline_start, Ticket.created_at < recent_start)
        ).all()

        created_or_updated = 0
        period_label = f"Last {window_days}d vs prior {baseline_days}d baseline"
        bucket_date = now.strftime("%Y-%m-%d")

        def _upsert_alert(
            alert_key: str,
            anomaly_type: str,
            title: str,
            dept_id: str | None,
            loc_id: str | None,
            observed: int,
            baseline_avg: float,
            explanation: str,
            ticket_ids: list[str],
            severity: str,
        ) -> None:
            nonlocal created_or_updated
            existing = db.scalar(select(AnomalyAlert).where(AnomalyAlert.alert_key == alert_key))
            if existing is None:
                db.add(
                    AnomalyAlert(
                        alert_key=alert_key,
                        anomaly_type=anomaly_type,
                        title=title,
                        department_id=dept_id,
                        location_id=loc_id,
                        observed_count=observed,
                        baseline_avg=round(baseline_avg, 2),
                        threshold_multiplier=cfg.anomaly_multiplier,
                        comparison_period=period_label,
                        severity=severity,
                        explanation_text=explanation,
                        supporting_ticket_ids_json=ticket_ids,
                        status="open",
                        last_run_id=run_id,
                    )
                )
            else:
                existing.observed_count = observed
                existing.baseline_avg = round(baseline_avg, 2)
                existing.explanation_text = explanation
                existing.supporting_ticket_ids_json = ticket_ids
                existing.last_run_id = run_id
            created_or_updated += 1

        # 1. Department workload spikes
        recent_by_dept: dict[str, list[Ticket]] = defaultdict(list)
        base_by_dept: dict[str, int] = defaultdict(int)
        for t in recent_tickets:
            recent_by_dept[t.department_id].append(t)
        for t in baseline_tickets:
            base_by_dept[t.department_id] += 1

        for dept_id, r_list in recent_by_dept.items():
            obs = len(r_list)
            base_avg = base_by_dept[dept_id] / window_factor
            # Require minimum absolute volume to prevent noisy alerts on 1-2 tickets
            threshold = max(cfg.min_pattern_count, base_avg * cfg.anomaly_multiplier)
            if obs >= threshold and (base_avg > 0 or obs >= cfg.min_pattern_count):
                dept = db.get(Department, dept_id)
                sev = "high" if (base_avg > 0 and obs >= base_avg * cfg.anomaly_multiplier * 1.5) else "medium"
                _upsert_alert(
                    alert_key=f"dept_spike:{dept_id}:{bucket_date}",
                    anomaly_type="department_workload_spike",
                    title=f"Complaint spike in {dept.name if dept else 'Department'}",
                    dept_id=dept_id,
                    loc_id=None,
                    observed=obs,
                    baseline_avg=base_avg,
                    explanation=f"Observed {obs} complaint(s) in the last {window_days} days vs baseline average of {base_avg:.2f} per {window_days}-day window (threshold multiplier: {cfg.anomaly_multiplier}x).",
                    ticket_ids=[t.id for t in r_list],
                    severity=sev,
                )

        # 2. Location spikes
        recent_by_loc: dict[str, list[Ticket]] = defaultdict(list)
        base_by_loc: dict[str, int] = defaultdict(int)
        for t in recent_tickets:
            if t.location_id:
                recent_by_loc[t.location_id].append(t)
        for t in baseline_tickets:
            if t.location_id:
                base_by_loc[t.location_id] += 1

        for loc_id, r_list in recent_by_loc.items():
            obs = len(r_list)
            base_avg = base_by_loc[loc_id] / window_factor
            threshold = max(cfg.min_pattern_count, base_avg * cfg.anomaly_multiplier)
            if obs >= threshold:
                loc = db.get(Location, loc_id)
                _upsert_alert(
                    alert_key=f"loc_spike:{loc_id}:{bucket_date}",
                    anomaly_type="location_spike",
                    title=f"Repeated complaint spike at {loc.full_path if loc else 'Location'}",
                    dept_id=r_list[0].department_id,
                    loc_id=loc_id,
                    observed=obs,
                    baseline_avg=base_avg,
                    explanation=f"Observed {obs} complaint(s) at this verified location in {window_days} days vs baseline average of {base_avg:.2f}.",
                    ticket_ids=[t.id for t in r_list],
                    severity="high" if obs >= threshold * 1.5 else "medium",
                )

        # 3. Overdue / SLA-breached spikes by department
        overdue_tickets = db.scalars(
            select(Ticket).where(Ticket.status.in_(OPEN_STATUSES), Ticket.sla_status == "breached")
        ).all()
        overdue_by_dept: dict[str, list[Ticket]] = defaultdict(list)
        for t in overdue_tickets:
            overdue_by_dept[t.department_id].append(t)
        for dept_id, o_list in overdue_by_dept.items():
            if len(o_list) >= cfg.min_pattern_count:
                dept = db.get(Department, dept_id)
                _upsert_alert(
                    alert_key=f"overdue_spike:{dept_id}:{bucket_date}",
                    anomaly_type="overdue_spike",
                    title=f"SLA-breached backlog in {dept.name if dept else 'Department'}",
                    dept_id=dept_id,
                    loc_id=None,
                    observed=len(o_list),
                    baseline_avg=0.0,
                    explanation=f"{len(o_list)} open complaint(s) are currently past their configured SLA resolution deadline.",
                    ticket_ids=[t.id for t in o_list],
                    severity="high",
                )

        return created_or_updated


class DuplicateDetectionService:
    """Non-destructive potential duplicate detection; never merges, deletes, or hides tickets."""

    @staticmethod
    def analyze(db: Session, *, cfg: IntelligenceSetting, run_id: str, now: datetime) -> int:
        lookback = now - timedelta(days=cfg.analysis_lookback_days)
        tickets = db.scalars(
            select(Ticket)
            .where(Ticket.created_at >= lookback, Ticket.status != "rejected")
            .order_by(Ticket.created_at.desc())
        ).all()

        # Precompute token sets once
        tok_map = {t.id: _tokenize(f"{t.title} {t.description}") for t in tickets}
        found = 0

        for i in range(len(tickets)):
            a = tickets[i]
            for j in range(i + 1, len(tickets)):
                b = tickets[j]
                if a.category_id != b.category_id:
                    continue
                if abs((_ensure_utc(a.created_at) - _ensure_utc(b.created_at)).total_seconds()) > 14 * 86400:
                    continue

                reasons: list[str] = ["Same complaint category"]
                score = 0.25
                if a.location_id and b.location_id and a.location_id == b.location_id:
                    score += 0.30
                    reasons.append("Same verified location")
                text_sim = _jaccard_similarity(tok_map[a.id], tok_map[b.id])
                if text_sim > 0:
                    score += min(0.45, text_sim * 0.65)
                    reasons.append(f"Text similarity overlap ({round(text_sim * 100)}%)")

                if score < cfg.duplicate_similarity_threshold:
                    continue

                ordered = sorted([a.id, b.id])
                pair_key = f"{ordered[0]}:{ordered[1]}"
                existing = db.scalar(
                    select(DuplicateDetectionResult).where(DuplicateDetectionResult.pair_key == pair_key)
                )
                if existing is None:
                    db.add(
                        DuplicateDetectionResult(
                            pair_key=pair_key,
                            ticket_id=a.id,
                            similar_ticket_id=b.id,
                            department_id=a.department_id,
                            similarity_score=round(min(1.0, score), 3),
                            similarity_reasons_json=reasons,
                            status="pending_review",
                            last_run_id=run_id,
                        )
                    )
                    found += 1
                else:
                    existing.similarity_score = round(min(1.0, score), 3)
                    existing.similarity_reasons_json = reasons
                    existing.last_run_id = run_id

        return found


class SLAIntelligenceService:
    """Monitors strictly configured SLA policies and deadlines; never invents targets."""

    @staticmethod
    def build_insights(db: Session, *, allowed_dept_ids: list[str] | None = None) -> dict[str, Any]:
        stmt = select(Ticket)
        if allowed_dept_ids is not None:
            stmt = stmt.where(Ticket.department_id.in_(allowed_dept_ids or ["__none__"]))
        tickets = db.scalars(stmt).all()
        dept_map = {d.id: d.name for d in db.scalars(select(Department)).all()}
        now = utcnow()

        configured_count = 0
        not_configured_count = 0
        approaching = 0
        breached = 0
        met = 0
        dept_stats: dict[str, dict[str, Any]] = {}

        for t in tickets:
            d_name = dept_map.get(t.department_id, t.department_id)
            bucket = dept_stats.setdefault(
                t.department_id,
                {
                    "department_id": t.department_id,
                    "department_name": d_name,
                    "configured": 0,
                    "not_configured": 0,
                    "approaching": 0,
                    "breached": 0,
                    "met": 0,
                },
            )
            if t.sla_policy_id is None or t.resolution_due_at is None:
                not_configured_count += 1
                bucket["not_configured"] += 1
                continue

            configured_count += 1
            bucket["configured"] += 1
            due = _ensure_utc(t.resolution_due_at)
            if t.status in ("resolved", "verified_closed"):
                resolved_at = _ensure_utc(t.resolved_at) if t.resolved_at else now
                if resolved_at <= due:
                    met += 1
                    bucket["met"] += 1
                else:
                    breached += 1
                    bucket["breached"] += 1
            elif t.sla_status == "breached" or now > due:
                breached += 1
                bucket["breached"] += 1
            else:
                created = _ensure_utc(t.created_at)
                total = max(1.0, (due - created).total_seconds())
                remaining = (due - now).total_seconds()
                if remaining / total <= 0.25 or t.sla_status == "at_risk":
                    approaching += 1
                    bucket["approaching"] += 1

        dept_rows = []
        for row in dept_stats.values():
            denom = row["met"] + row["breached"]
            row["compliance_percent"] = round((row["met"] / denom) * 100.0, 1) if denom > 0 else None
            dept_rows.append(row)

        return {
            "sla_configured_tickets": configured_count,
            "sla_not_configured_tickets": not_configured_count,
            "approaching_count": approaching,
            "breached_count": breached,
            "met_count": met,
            "message": (
                "SLA not configured for some or all tickets; configure approved SLA policies to enable deadline monitoring."
                if not_configured_count > 0
                else None
            ),
            "departments": sorted(dept_rows, key=lambda r: r["breached"], reverse=True),
        }


class PreventiveMaintenanceService:
    """Generates traceable preventive maintenance recommendations from verified patterns & predictions."""

    @staticmethod
    def generate(db: Session, *, cfg: IntelligenceSetting, run_id: str) -> int:
        created = 0
        period = f"Last {cfg.analysis_lookback_days} days"

        patterns = db.scalars(
            select(ComplaintPattern).where(ComplaintPattern.status == "detected")
        ).all()
        for p in patterns:
            rec_key = f"from_pattern:{p.pattern_key}"
            existing = db.scalar(
                select(MaintenanceRecommendation).where(MaintenanceRecommendation.rec_key == rec_key)
            )
            if existing is not None:
                continue
            db.add(
                MaintenanceRecommendation(
                    rec_key=rec_key,
                    recommendation_type="recurring_fault_investigation"
                    if p.pattern_type == "recurring_location_category"
                    else "infrastructure_review",
                    title=f"Preventive Review: {p.title}",
                    department_id=p.department_id,
                    location_id=p.location_id,
                    suggested_priority="high" if p.complaint_count >= cfg.min_pattern_count + 2 else "medium",
                    reason=f"{p.complaint_count} recurring complaints detected. {p.similarity_basis}",
                    suggested_next_action="Schedule authorized inspection and review root cause before recurring failures escalate.",
                    evidence_ticket_ids_json=p.supporting_ticket_ids_json,
                    analysis_period=period,
                    status="pending_review",
                    last_run_id=run_id,
                )
            )
            created += 1

        risky_preds = db.scalars(
            select(PredictionResult).where(
                PredictionResult.data_sufficiency == "sufficient",
                PredictionResult.risk_level.in_(("high", "medium")),
            )
        ).all()
        for pred in risky_preds:
            rec_key = f"from_prediction:{pred.target_key}"
            existing = db.scalar(
                select(MaintenanceRecommendation).where(MaintenanceRecommendation.rec_key == rec_key)
            )
            if existing is not None:
                continue
            db.add(
                MaintenanceRecommendation(
                    rec_key=rec_key,
                    recommendation_type="asset_inspection" if pred.asset_id else "preventive_inspection",
                    title=f"Inspection Suggested: {pred.target_label}",
                    department_id=pred.department_id,
                    location_id=pred.location_id,
                    asset_id=pred.asset_id,
                    suggested_priority="high" if pred.risk_level == "high" else "medium",
                    reason=pred.explanation_text,
                    suggested_next_action="Verify historical fault log and approve preventive inspection task if warranted.",
                    evidence_ticket_ids_json=pred.evidence_ticket_ids_json,
                    analysis_period=period,
                    status="pending_review",
                    last_run_id=run_id,
                )
            )
            created += 1

        return created


class AIRecommendationService:
    """Handles human review, rejection, and optional conversion into real Tickets."""

    @staticmethod
    def approve(
        db: Session,
        *,
        rec: MaintenanceRecommendation,
        reviewer: User,
        reason: str | None,
        convert_to_ticket: bool,
    ) -> Ticket | None:
        now = utcnow()
        rec.reviewer_id = reviewer.id
        rec.reviewed_at = now
        rec.decision_reason = reason.strip() if reason else "Approved by authorized reviewer."

        created_ticket: Ticket | None = None
        if convert_to_ticket:
            from app.services.tickets import apply_sla_to_ticket, generate_ticket_number

            cat = db.scalar(
                select(Category).where(
                    Category.department_id == rec.department_id,
                    Category.is_active.is_(True),
                )
            )
            if cat is None:
                # Fallback to any active category if department lacks one
                cat = db.scalar(select(Category).where(Category.is_active.is_(True)))
            if cat is not None:
                created_ticket = Ticket(
                    ticket_number=generate_ticket_number(db),
                    reporter_id=reviewer.id,
                    department_id=rec.department_id,
                    category_id=cat.id,
                    location_id=rec.location_id,
                    title=rec.title[:200],
                    description=(
                        f"[Preventive Maintenance Request — Approved Recommendation]\n\n"
                        f"Reason: {rec.reason}\nNext Action: {rec.suggested_next_action}"
                    ),
                    priority=rec.suggested_priority or "medium",
                    status="pending_assignment",
                    input_channel="text",
                    input_language="en",
                )
                db.add(created_ticket)
                db.flush()
                apply_sla_to_ticket(db, created_ticket)
                rec.converted_ticket_id = created_ticket.id
                rec.status = "converted_to_ticket"
                return created_ticket

        rec.status = "approved"
        return created_ticket


class WorkflowAutomationEngine:
    """Runs approved low-risk automations with strict idempotency, retries, and loop guards."""

    @staticmethod
    def _find_department_leads(db: Session, department_id: str | None) -> list[User]:
        stmt = (
            select(User)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .where(User.is_active.is_(True), Role.key.in_(("hod", "facility_manager", "system_admin")))
        )
        if department_id:
            stmt = stmt.where((User.department_id == department_id) | (Role.key == "system_admin"))
        return list(db.scalars(stmt.distinct()).all())

    @staticmethod
    def execute_rule(
        db: Session,
        *,
        rule: AutomationRule,
        target_entity_type: str = "system",
        target_entity_id: str | None = None,
        idempotency_key: str,
        depth: int = 0,
    ) -> AutomationExecution:
        # Infinite loop protection
        if depth > 2:
            exec_row = AutomationExecution(
                rule_id=rule.id,
                idempotency_key=idempotency_key,
                target_entity_type=target_entity_type,
                target_entity_id=target_entity_id,
                status="skipped",
                result_json={"reason": "Loop guard prevented nested automation execution."},
            )
            db.add(exec_row)
            db.flush()
            return exec_row

        existing = db.scalar(
            select(AutomationExecution).where(AutomationExecution.idempotency_key == idempotency_key)
        )
        if existing is not None and existing.status in {"succeeded", "skipped"}:
            return existing
        if existing is not None and existing.attempt_count >= rule.max_retries:
            return existing

        exec_row = existing or AutomationExecution(
            rule_id=rule.id,
            idempotency_key=idempotency_key,
            target_entity_type=target_entity_type,
            target_entity_id=target_entity_id,
            attempt_count=0,
        )
        if not rule.is_enabled:
            exec_row.status = "skipped"
            exec_row.attempt_count += 1
            exec_row.result_json = {"reason": "Automation rule is disabled."}
            exec_row.executed_at = utcnow()
            db.add(exec_row)
            db.flush()
            return exec_row

        if rule.action_type not in ALLOWED_AUTOMATION_ACTIONS:
            exec_row.status = "failed"
            exec_row.attempt_count += 1
            exec_row.error_message = f"Action '{rule.action_type}' is not in the approved low-risk allowlist."
            exec_row.executed_at = utcnow()
            db.add(exec_row)
            db.flush()
            return exec_row

        exec_row.attempt_count += 1
        exec_row.executed_at = utcnow()
        try:
            result_data: dict[str, Any] = {}
            if rule.action_type == "trigger_routing_recommendation":
                unassigned = db.scalars(
                    select(Ticket).where(
                        Ticket.current_assignee_id.is_(None),
                        Ticket.status == "pending_assignment",
                    ).limit(20)
                ).all()
                generated = 0
                for t in unassigned:
                    if target_entity_id and t.id != target_entity_id:
                        continue
                    build_routing_recommendation(db, ticket=t)
                    generated += 1
                result_data = {"routing_recommendations_generated": generated}

            elif rule.action_type == "sla_breach_alert":
                breached = db.scalars(
                    select(Ticket).where(
                        Ticket.status.in_(OPEN_STATUSES),
                        Ticket.sla_policy_id.is_not(None),
                        Ticket.resolution_due_at.is_not(None),
                        Ticket.resolution_due_at < utcnow(),
                    )
                ).all()
                notified = 0
                for t in breached:
                    t.sla_status = "breached"
                    for lead in WorkflowAutomationEngine._find_department_leads(db, t.department_id):
                        emit_notification(
                            db,
                            recipient_id=lead.id,
                            ticket_id=t.id,
                            event_type="sla_breached",
                            title=f"SLA Breached: {t.ticket_number}",
                            body=f"{t.title} has passed its configured resolution deadline.",
                        )
                        notified += 1
                result_data = {"breached_tickets": len(breached), "alerts_sent": notified}

            elif rule.action_type == "pending_assignment_reminder":
                pending = db.scalars(
                    select(Ticket).where(
                        Ticket.current_assignee_id.is_(None),
                        Ticket.status == "pending_assignment",
                    )
                ).all()
                notified = 0
                for t in pending:
                    for lead in WorkflowAutomationEngine._find_department_leads(db, t.department_id):
                        emit_notification(
                            db,
                            recipient_id=lead.id,
                            ticket_id=t.id,
                            event_type="assignment_pending",
                            title=f"Pending Assignment: {t.ticket_number}",
                            body=t.title,
                        )
                        notified += 1
                result_data = {"pending_tickets": len(pending), "reminders_sent": notified}

            elif rule.action_type == "detect_duplicates":
                cfg = get_intelligence_settings(db)
                run = AnalysisRun(
                    run_type="duplicates",
                    status="completed",
                    algorithm_version=ALGORITHM_VERSION,
                    completed_at=utcnow(),
                )
                db.add(run)
                db.flush()
                count = DuplicateDetectionService.analyze(db, cfg=cfg, run_id=run.id, now=utcnow())
                result_data = {"new_duplicate_candidates": count}

            elif rule.action_type == "refresh_intelligence_insights":
                run = IntelligenceOrchestrator.run_full_analysis(db, run_type="full", triggered_by=None)
                result_data = {"analysis_run_id": run.id, "summary": run.summary_json}

            exec_row.status = "succeeded"
            exec_row.error_message = None
            exec_row.result_json = result_data
        except Exception as exc:
            exec_row.status = "failed"
            exec_row.error_message = str(exc)[:500]
            exec_row.result_json = None

        db.add(exec_row)
        db.flush()
        return exec_row


class IntelligenceOrchestrator:
    """Runs coordinated intelligence analysis and persists verifiable AnalysisRun records."""

    @staticmethod
    def run_full_analysis(
        db: Session,
        *,
        run_type: str = "full",
        triggered_by: str | None = None,
    ) -> AnalysisRun:
        cfg = get_intelligence_settings(db)
        now = utcnow()
        period_start = now - timedelta(days=cfg.analysis_lookback_days)
        total_records = db.scalar(select(func.count(Ticket.id)).where(Ticket.created_at >= period_start)) or 0

        run = AnalysisRun(
            run_type=run_type,
            status="running",
            period_start=period_start,
            period_end=now,
            records_analyzed=int(total_records),
            algorithm_version=ALGORITHM_VERSION,
            triggered_by=triggered_by,
            started_at=now,
        )
        db.add(run)
        db.flush()

        summary: dict[str, Any] = {}
        try:
            if run_type in {"full", "patterns"}:
                summary["patterns_upserted"] = ComplaintPatternAnalyzer.analyze(db, cfg=cfg, run_id=run.id, now=now)
            if run_type in {"full", "predictive"}:
                summary["predictions_upserted"] = PredictiveMaintenanceService.analyze(db, cfg=cfg, run_id=run.id, now=now)
            if run_type in {"full", "anomalies"}:
                summary["anomalies_upserted"] = AnomalyDetectionService.analyze(db, cfg=cfg, run_id=run.id, now=now)
            if run_type in {"full", "duplicates"}:
                summary["duplicates_detected"] = DuplicateDetectionService.analyze(db, cfg=cfg, run_id=run.id, now=now)
            if run_type in {"full", "recommendations"}:
                summary["recommendations_created"] = PreventiveMaintenanceService.generate(db, cfg=cfg, run_id=run.id)

            run.status = "completed"
            run.summary_json = summary
            run.completed_at = utcnow()
        except Exception as exc:
            run.status = "failed"
            run.error_message = str(exc)[:500]
            run.completed_at = utcnow()
        db.flush()
        return run
