from __future__ import annotations

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.integrations.ai.classifier import (
    ClassificationProviderResult,
    ClassifierProviderError,
    get_classification_provider,
)
from app.integrations.ai.speech import detect_campus_language
from app.models.master_data import Category, Department
from app.models.vision import ImageAnalysis
from app.models.voice import VoiceTranscription

SAFETY_PATTERNS = re.compile(
    r"\b(spark|sparks|sparking|exposed\s+wir\w*|short\s+circuit|fire|smoke|gas\s+leak|"
    r"electric\s+shock|live\s+wire|collaps\w*|burning\s+smell)\b|தீ|புகை|மின்சார அதிர்ச்சி",
    re.IGNORECASE,
)

ROOM_OR_LOC_CUE = re.compile(
    r"\b(room|lab|hall|classroom|block|floor|corridor|restroom|washroom|bathroom|canteen|library)\b",
    re.IGNORECASE,
)


def load_hierarchical_catalog(
    db: Session,
) -> tuple[
    list[dict[str, Any]],
    dict[str, Department],
    dict[str, Category],
    dict[str, Category],
]:
    """
    Loads active departments -> top-level categories -> subcategories dynamically from DB.
    Never hardcodes department IDs or invents categories.
    """
    depts = db.scalars(
        select(Department).where(Department.is_active.is_(True)).order_by(Department.display_order)
    ).all()
    cats = db.scalars(
        select(Category).where(Category.is_active.is_(True)).order_by(Category.display_order)
    ).all()

    dept_by_code = {d.code: d for d in depts}
    cat_by_code = {c.code: c for c in cats}
    cat_by_id = {c.id: c for c in cats}

    catalog: list[dict[str, Any]] = []
    for d in depts:
        dept_cats = [c for c in cats if c.department_id == d.id]
        parents = [c for c in dept_cats if c.parent_category_id is None]
        if not parents:
            parents = dept_cats

        cat_entries = []
        for parent in parents:
            subs = [c for c in dept_cats if c.parent_category_id == parent.id]
            cat_entries.append(
                {
                    "category_code": parent.code,
                    "category_name": parent.name,
                    "category_name_ta": parent.name_ta,
                    "subcategories": [
                        {
                            "subcategory_code": sc.code,
                            "subcategory_name": sc.name,
                            "subcategory_name_ta": sc.name_ta,
                        }
                        for sc in subs
                    ],
                }
            )
        catalog.append(
            {
                "department_code": d.code,
                "department_name": d.name,
                "categories": cat_entries,
            }
        )

    return catalog, dept_by_code, cat_by_code, cat_by_id


def normalize_complaint_input(text: str | None) -> str:
    """Whitespace-normalizes text strictly for model input without rewriting meaning."""
    if not text:
        return ""
    return re.sub(r"\s+", " ", text).strip()


def validate_and_resolve_classification(
    *,
    result: ClassificationProviderResult,
    dept_by_code: dict[str, Department],
    cat_by_code: dict[str, Category],
    cat_by_id: dict[str, Category],
    combined_text: str,
    location_context: str | None,
    voice_tx: VoiceTranscription | None,
    vision_rows: list[ImageAnalysis],
) -> dict[str, Any]:
    dept = dept_by_code.get(result.department_code) if result.department_code else None
    cat = cat_by_code.get(result.category_code) if result.category_code else None
    subcat = cat_by_code.get(result.subcategory_code) if result.subcategory_code else None

    uncertainties = list(result.uncertainties)
    contradictions = list(result.contradictions)
    missing = list(result.missing_information)
    questions = list(result.follow_up_questions)

    # Validate category belongs to matched department
    if cat is not None and dept is not None and cat.department_id != dept.id:
        uncertainties.append("Suggested category did not belong to the suggested department; manual selection required.")
        cat = None
    elif cat is not None and dept is None:
        # Infer active department owning a validated category code
        for d in dept_by_code.values():
            if d.id == cat.department_id:
                dept = d
                break

    # Validate subcategory hierarchy
    if subcat is not None:
        if dept is not None and subcat.department_id != dept.id:
            uncertainties.append("Suggested subcategory did not belong to the suggested department.")
            subcat = None
        elif cat is not None and subcat.parent_category_id not in (None, cat.id):
            uncertainties.append("Suggested subcategory did not match the selected parent category.")
            subcat = None
        elif cat is None and subcat.parent_category_id and subcat.parent_category_id in cat_by_id:
            cat = cat_by_id[subcat.parent_category_id]

    if result.department_code and dept is None:
        uncertainties.append("AI suggested an unrecognized or inactive department; please select manually.")
    if result.category_code and cat is None:
        uncertainties.append("AI suggested an unrecognized or inactive category; please select manually.")

    # Cross-source contradiction detection across voice & vision
    voice_dept_id = (voice_tx.extracted_json or {}).get("suggested_department_id") if voice_tx else None
    for va in vision_rows:
        if va.suggested_department_id and voice_dept_id and va.suggested_department_id != voice_dept_id:
            msg = "Voice transcription and image analysis point to different departments; please confirm the right one."
            if msg not in contradictions:
                contradictions.append(msg)
        if va.suggested_department_id and dept and va.suggested_department_id != dept.id:
            msg = "Final classification differs from an attached image analysis suggestion; please verify."
            if msg not in contradictions:
                contradictions.append(msg)

    # Non-repetitive missing location check (never ask if already provided!)
    has_location = bool(
        (location_context and location_context.strip())
        or ROOM_OR_LOC_CUE.search(combined_text)
    )
    if not has_location:
        if not any("location" in m.lower() or "room" in m.lower() or "block" in m.lower() for m in missing):
            missing.append("Exact campus block, floor, or room number")
        if not any("where" in q.lower() or "which" in q.lower() or "room" in q.lower() or "location" in q.lower() for q in questions):
            questions.append("Which room, lab, or campus area has this issue?")

    # Safety hazard detection (deterministic belt-and-suspenders alongside LLM)
    safety_flag = bool(result.safety_risk or SAFETY_PATTERNS.search(combined_text))
    safety_note = result.safety_note
    if safety_flag and not safety_note:
        safety_note = "Potential safety hazard detected in description; flagged for immediate authorized review."

    # Determine status & qualitative confidence conservatively (never overclaim!)
    status_val = result.classification_status
    confidence_val = result.confidence_level

    if not combined_text.strip():
        status_val = "insufficient_information"
        confidence_val = "insufficient_information"
    elif dept is None or cat is None:
        if status_val == "completed":
            status_val = "manual_classification_required"
        if confidence_val == "high":
            confidence_val = "low"

    if contradictions and confidence_val == "high":
        confidence_val = "medium"

    if len(questions) > 2:
        questions = questions[:2]

    return {
        "classification_status": status_val,
        "confidence_level": confidence_val,
        "safety_flag": safety_flag,
        "safety_note": safety_note,
        "suggested_title": result.issue_title,
        "suggested_summary": result.issue_summary,
        "suggested_department_id": dept.id if dept else None,
        "suggested_category_id": cat.id if cat else None,
        "suggested_subcategory_id": subcat.id if subcat else None,
        "suggested_priority": result.priority_level,
        "priority_reason": result.priority_reason,
        "missing_information": missing,
        "follow_up_questions": questions,
        "uncertainties": uncertainties,
        "contradictions": contradictions,
    }


def run_centralized_classification(
    db: Session,
    settings: Settings,
    *,
    raw_text: str,
    voice_tx: VoiceTranscription | None,
    vision_rows: list[ImageAnalysis],
    location_context: str | None,
    language_hint: str = "auto",
) -> tuple[str, str, str, list[str], dict[str, Any]]:
    """
    Executes the centralized multilingual/multimodal classification pipeline.
    Returns (provider, model, detected_language, input_sources, validated_result).
    Raises ClassifierProviderError on unconfigured provider, timeout, rate limit, or malformed output.
    """
    input_sources: list[str] = []
    if raw_text.strip():
        input_sources.append("text")

    voice_transcript = None
    if voice_tx is not None:
        input_sources.append("voice")
        voice_transcript = (voice_tx.edited_transcript or voice_tx.raw_transcript or "").strip() or None

    vision_obs: list[str] = []
    if vision_rows:
        input_sources.append("image")
        for row in vision_rows:
            desc = (row.edited_description or row.issue_description or "").strip()
            parts = []
            if row.visible_issue:
                parts.append(f"Visible issue: {row.visible_issue}")
            if desc:
                parts.append(desc)
            if parts:
                vision_obs.append(" — ".join(parts))

    combined_for_lang = " ".join(
        part for part in [raw_text.strip(), voice_transcript or "", " ".join(vision_obs)] if part
    )
    detected_lang = (
        language_hint
        if language_hint in {"en", "ta", "tanglish", "mixed"}
        else detect_campus_language(combined_for_lang, requested_mode=language_hint)
    )

    if not combined_for_lang.strip():
        raise ClassifierProviderError(
            code="VALIDATION_ERROR",
            message="Provide complaint text, a voice transcript, or image analysis before running classification.",
            status_code=422,
        )

    catalog, dept_by_code, cat_by_code, cat_by_id = load_hierarchical_catalog(db)
    provider = get_classification_provider(settings)

    result = provider.classify(
        user_text=normalize_complaint_input(raw_text),
        voice_transcript=normalize_complaint_input(voice_transcript),
        vision_observations=vision_obs,
        location_context=normalize_complaint_input(location_context),
        language_hint=detected_lang,
        catalog=catalog,
    )

    validated = validate_and_resolve_classification(
        result=result,
        dept_by_code=dept_by_code,
        cat_by_code=cat_by_code,
        cat_by_id=cat_by_id,
        combined_text=combined_for_lang,
        location_context=location_context,
        voice_tx=voice_tx,
        vision_rows=vision_rows,
    )
    return result.provider, result.model, detected_lang, input_sources, validated
