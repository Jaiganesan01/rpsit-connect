from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.base import utcnow
from app.models.master_data import Category
from app.models.vision import ImageAnalysis
from app.models.voice import VoiceSession, VoiceTranscription
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def _seed_subcategory(db: Session, parent: Category, code: str, name: str) -> Category:
    sub = Category(
        department_id=parent.department_id,
        parent_category_id=parent.id,
        code=code,
        name=name,
        default_priority="medium",
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return sub


def test_classifier_config_unconfigured_and_invalid_json(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    stu = create_user(
        db,
        email="cls.u1@rpsit.edu.in",
        role_key="student",
        full_name="Classifier Student",
        institutional_id="24CL001",
        department_code="IT_NETWORK",
    )
    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    cfg = c_stu.get("/api/v1/ai/classifier/config")
    assert cfg.status_code == 200
    assert cfg.json()["data"]["provider_configured"] is False
    assert "api_key" not in cfg.text

    # Unconfigured provider returns honest 503
    unconf = c_stu.post(
        "/api/v1/ai/classify-complaint",
        json={"text": "Fan is not working in our classroom."},
        headers=csrf_headers(csrf),
    )
    assert unconf.status_code == 503
    assert unconf.json()["error"]["code"] == "AI_PROVIDER_UNCONFIGURED"

    # Empty input fails 422
    monkeypatch.setenv("CLASSIFIER_PROVIDER", "groq")
    monkeypatch.setenv("CLASSIFIER_API_KEY", "test-cls-key")
    get_settings.cache_clear()

    empty_req = c_stu.post(
        "/api/v1/ai/classify-complaint",
        json={"text": "   "},
        headers=csrf_headers(csrf),
    )
    assert empty_req.status_code == 503 or empty_req.status_code == 422

    # Malformed JSON from provider fails cleanly with 502
    def bad_post(self, url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": "{broken-json"}}]},
        )

    monkeypatch.setattr(httpx.Client, "post", bad_post)
    bad = c_stu.post(
        "/api/v1/ai/classify-complaint",
        json={"text": "Wi-Fi is down in second floor lab."},
        headers=csrf_headers(csrf),
    )
    assert bad.status_code == 502
    assert bad.json()["error"]["code"] == "CLASSIFIER_INVALID_RESPONSE"


def test_multilingual_hierarchy_safety_missing_info_and_hallucination_guard(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    elec_dept, elec_cat, _ = seed_category_and_location(
        db,
        department_code="ELECTRICAL",
        category_code="ELEC_MAINT",
        category_name="Electrical Maintenance",
    )
    fan_sub = _seed_subcategory(db, elec_cat, "FAN_REPAIR", "Fan Repair")
    it_dept, it_cat, _ = seed_category_and_location(
        db,
        department_code="IT_NETWORK",
        category_code="NET_CONN",
        category_name="Network Connectivity",
    )

    stu = create_user(
        db,
        email="cls.lang@rpsit.edu.in",
        role_key="student",
        full_name="Multilingual Tester",
        institutional_id="24CL002",
        department_code="IT_NETWORK",
    )
    monkeypatch.setenv("CLASSIFIER_PROVIDER", "openai")
    monkeypatch.setenv("CLASSIFIER_API_KEY", "test-openai-cls-key")
    monkeypatch.setenv("CLASSIFIER_MODEL", "gpt-4o-mini")
    get_settings.cache_clear()

    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    samples = [
        # Tamil with missing location -> adds follow-up question
        (
            "எங்க வகுப்பறையில் மின்விசிறி வேலை செய்யவில்லை.",
            {
                "classification_status": "completed",
                "issue_title": "Classroom Fan Not Working",
                "issue_summary": "User reports a non-functioning classroom fan.",
                "department_code": "ELECTRICAL",
                "category_code": "ELEC_MAINT",
                "subcategory_code": "FAN_REPAIR",
                "priority_level": "medium",
                "priority_reason": "Classroom fan is out of service.",
                "confidence_level": "high",
                "safety_risk": False,
                "safety_note": None,
                "missing_information": [],
                "follow_up_questions": [],
                "uncertainties": [],
                "contradictions": [],
            },
            "completed",
            elec_dept.id,
            elec_cat.id,
            fan_sub.id,
            False,
            True,  # expect missing location question added
        ),
        # Tanglish with explicit room -> must NOT ask duplicate room question
        (
            "Enga class room 204 la fan work aagala.",
            {
                "classification_status": "completed",
                "issue_title": "Fan Not Working",
                "issue_summary": "Fan in room 204 is not operating.",
                "department_code": "ELECTRICAL",
                "category_code": "ELEC_MAINT",
                "subcategory_code": "FAN_REPAIR",
                "priority_level": "medium",
                "priority_reason": "Equipment malfunction in classroom.",
                "confidence_level": "high",
                "safety_risk": False,
                "safety_note": None,
                "missing_information": [],
                "follow_up_questions": [],
                "uncertainties": [],
                "contradictions": [],
            },
            "completed",
            elec_dept.id,
            elec_cat.id,
            fan_sub.id,
            False,
            False,
        ),
        # Safety hazard (exposed wires / sparks) -> safety_flag True
        (
            "Exposed wire sparking near corridor switchboard.",
            {
                "classification_status": "completed",
                "issue_title": "Exposed Sparking Electrical Wire",
                "issue_summary": "Immediate electrical hazard near switchboard.",
                "department_code": "ELECTRICAL",
                "category_code": "ELEC_MAINT",
                "subcategory_code": None,
                "priority_level": "critical",
                "priority_reason": "Active sparking presents shock/fire danger.",
                "confidence_level": "high",
                "safety_risk": True,
                "safety_note": "Potential immediate electrical safety hazard.",
                "missing_information": [],
                "follow_up_questions": [],
                "uncertainties": [],
                "contradictions": [],
            },
            "completed",
            elec_dept.id,
            elec_cat.id,
            None,
            True,
            False,
        ),
        # Mixed Tamil-English with hallucinated category -> downgraded to manual_classification_required
        (
            "Lab-ல internet romba slow-ஆ இருக்கு.",
            {
                "classification_status": "completed",
                "issue_title": "Slow Internet in Lab",
                "issue_summary": "User reports slow internet speed in lab.",
                "department_code": "IT_NETWORK",
                "category_code": "INVENTED_NONEXISTENT_CAT",
                "subcategory_code": None,
                "priority_level": None,
                "priority_reason": None,
                "confidence_level": "high",
                "safety_risk": False,
                "safety_note": None,
                "missing_information": [],
                "follow_up_questions": [],
                "uncertainties": [],
                "contradictions": [],
            },
            "manual_classification_required",
            it_dept.id,
            None,
            None,
            False,
            False,
        ),
    ]

    for text, llm_json, exp_status, exp_dept, exp_cat, exp_sub, exp_safety, exp_ask_loc in samples:
        def fake_post(self, url, **kwargs):
            return httpx.Response(
                200,
                request=httpx.Request("POST", url),
                json={"choices": [{"message": {"content": json.dumps(llm_json)}}]},
            )

        monkeypatch.setattr(httpx.Client, "post", fake_post)
        resp = c_stu.post(
            "/api/v1/ai/classify-complaint",
            json={"text": text},
            headers=csrf_headers(csrf),
        )
        assert resp.status_code == 201, resp.text
        data = resp.json()["data"]
        assert data["classification_status"] == exp_status
        assert data["department"]["id"] == exp_dept
        assert data["category"]["id"] == exp_cat
        assert data["subcategory"]["id"] == exp_sub
        assert data["safety_flag"] is exp_safety
        assert data["requires_user_review"] is True
        assert data["original_text"] == text
        if exp_ask_loc:
            assert len(data["follow_up_questions"]) >= 1
        else:
            assert data["follow_up_questions"] == []


def test_multimodal_fusion_contradiction_confirm_ticket_link_override_and_metrics(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    elec_dept, elec_cat, loc = seed_category_and_location(
        db, department_code="ELECTRICAL", category_code="ELEC_MAIN", category_name="Electrical Repairs"
    )
    cm_dept, cm_cat, _ = seed_category_and_location(
        db, department_code="CLASSROOM_MAINT", category_code="FURN_MAIN", category_name="Furniture"
    )

    stu_a = create_user(
        db,
        email="cls.a@rpsit.edu.in",
        role_key="student",
        full_name="Student A",
        institutional_id="24CA01",
        department_code="ELECTRICAL",
    )
    stu_b = create_user(
        db,
        email="cls.b@rpsit.edu.in",
        role_key="student",
        full_name="Student B",
        institutional_id="24CB01",
        department_code="ELECTRICAL",
    )
    admin = create_user(
        db,
        email="cls.admin@rpsit.edu.in",
        role_key="principal",
        full_name="Principal Reviewer",
        institutional_id="PRIN-CL",
    )

    # Seed voice + vision belonging to stu_a suggesting conflicting departments
    vs = VoiceSession(
        user_id=stu_a.id,
        consent_accepted=True,
        status="confirmed",
        expires_at=utcnow() + timedelta(hours=24),
    )
    db.add(vs)
    db.flush()
    vtx = VoiceTranscription(
        voice_session_id=vs.id,
        user_id=stu_a.id,
        provider="groq",
        model="whisper-large-v3",
        requested_language_mode="ta",
        detected_language="ta",
        raw_transcript="இது இரண்டு நாளா வேலை செய்யல.",
        edited_transcript="இது இரண்டு நாளா வேலை செய்யல.",
        extracted_json={"suggested_department_id": elec_dept.id},
        processing_status="confirmed",
        confirmed_at=utcnow(),
    )
    db.add(vtx)
    va = ImageAnalysis(
        user_id=stu_a.id,
        provider="openai",
        model="gpt-4o-mini",
        analysis_status="confirmed",
        visible_issue="Damaged chair",
        issue_description="Chair frame looks bent in classroom.",
        suggested_department_id=cm_dept.id,
        suggested_category_id=cm_cat.id,
        user_confirmed_at=utcnow(),
        expires_at=utcnow() + timedelta(hours=24),
    )
    db.add(va)
    db.commit()

    monkeypatch.setenv("CLASSIFIER_PROVIDER", "groq")
    monkeypatch.setenv("CLASSIFIER_API_KEY", "test-groq-cls-key")
    get_settings.cache_clear()

    def fusion_post(self, url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "classification_status": "completed",
                                    "issue_title": "Classroom Fan & Chair Issue",
                                    "issue_summary": "Combined voice and photo report.",
                                    "department_code": "ELECTRICAL",
                                    "category_code": "ELEC_MAIN",
                                    "subcategory_code": None,
                                    "priority_level": "medium",
                                    "priority_reason": "Two days without working fan.",
                                    "confidence_level": "high",
                                    "safety_risk": False,
                                    "safety_note": None,
                                    "missing_information": [],
                                    "follow_up_questions": [],
                                    "uncertainties": [],
                                    "contradictions": [],
                                }
                            )
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(httpx.Client, "post", fusion_post)

    c_a = make_client(isolated_env)
    _, a_csrf = login_client(c_a, stu_a.email)
    c_b = make_client(isolated_env)
    _, b_csrf = login_client(c_b, stu_b.email)
    c_adm = make_client(isolated_env)
    _, adm_csrf = login_client(c_adm, admin.email)

    cls_resp = c_a.post(
        "/api/v1/ai/classify-complaint",
        json={
            "text": "Classroom fan not working in room 101.",
            "voice_transcription_id": vtx.id,
            "vision_analysis_ids": [va.id],
        },
        headers=csrf_headers(a_csrf),
    )
    assert cls_resp.status_code == 201
    cls_data = cls_resp.json()["data"]
    cid = cls_data["id"]
    assert set(cls_data["input_sources"]) == {"text", "voice", "image"}
    assert len(cls_data["contradictions"]) >= 1
    assert cls_data["confidence_level"] == "medium"  # downgraded from high due to contradiction
    assert cls_data["original_voice_transcript"] == "இது இரண்டு நாளா வேலை செய்யல."

    # Cross-user access denied
    assert c_b.get(f"/api/v1/ai/classifications/{cid}").status_code == 404
    assert c_b.post(
        f"/api/v1/ai/classifications/{cid}/confirm",
        json={"confirmed_department_id": elec_dept.id},
        headers=csrf_headers(b_csrf),
    ).status_code == 404

    # Unconfirmed classification blocks ticket creation
    blocked = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Classroom fan issue",
            "description": "Classroom fan not working in room 101 for two days.",
            "department_id": elec_dept.id,
            "category_id": elec_cat.id,
            "location_id": loc.id,
            "ai_assisted": True,
            "user_confirmed_ai": True,
            "source_classification_id": cid,
        },
        headers=csrf_headers(a_csrf),
    )
    assert blocked.status_code == 422
    assert blocked.json()["error"]["code"] == "AI_CONFIRMATION_REQUIRED"

    # User confirms classification -> ticket links cleanly
    conf = c_a.post(
        f"/api/v1/ai/classifications/{cid}/confirm",
        json={
            "confirmed_title": "Classroom Fan Not Working (Room 101)",
            "confirmed_department_id": elec_dept.id,
            "confirmed_category_id": elec_cat.id,
            "confirmed_priority": "medium",
        },
        headers=csrf_headers(a_csrf),
    )
    assert conf.status_code == 200
    assert conf.json()["data"]["review_status"] == "edited"

    ticket_resp = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Classroom Fan Not Working (Room 101)",
            "description": "Classroom fan not working in room 101 for two days.",
            "department_id": elec_dept.id,
            "category_id": elec_cat.id,
            "location_id": loc.id,
            "ai_assisted": True,
            "user_confirmed_ai": True,
            "source_classification_id": cid,
        },
        headers=csrf_headers(a_csrf),
    )
    assert ticket_resp.status_code == 201

    # Admin override WITHOUT correction_reason fails 422
    no_reason = c_adm.post(
        f"/api/v1/ai/classifications/{cid}/review",
        json={
            "confirmed_department_id": cm_dept.id,
            "confirmed_category_id": cm_cat.id,
        },
        headers=csrf_headers(adm_csrf),
    )
    assert no_reason.status_code == 422

    # Admin override WITH correction_reason succeeds and is recorded
    override = c_adm.post(
        f"/api/v1/ai/classifications/{cid}/review",
        json={
            "confirmed_department_id": cm_dept.id,
            "confirmed_category_id": cm_cat.id,
            "correction_reason": "Primary visible defect is damaged furniture.",
        },
        headers=csrf_headers(adm_csrf),
    )
    assert override.status_code == 200
    assert override.json()["data"]["review_status"] == "overridden"

    # Feedback & Admin metrics
    fb = c_adm.post(
        f"/api/v1/ai/classifications/{cid}/feedback",
        json={"was_accurate": False, "error_type": "wrong_department", "comment": "Should be Classroom Maintenance"},
        headers=csrf_headers(adm_csrf),
    )
    assert fb.status_code == 201

    # Student cannot access admin metrics
    assert c_a.get("/api/v1/admin/ai/classification-metrics").status_code == 403

    metrics = c_adm.get("/api/v1/admin/ai/classification-metrics")
    assert metrics.status_code == 200
    mdata = metrics.json()["data"]
    assert mdata["total_classifications"] == 1
    assert mdata["feedback_total"] == 1
    assert mdata["feedback_accuracy_percent"] == 0.0
    assert mdata["feedback_error_breakdown"]["wrong_department"] == 1
