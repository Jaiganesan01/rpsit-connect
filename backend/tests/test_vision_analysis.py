from __future__ import annotations

import io
import json
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from PIL import Image
from sqlalchemy.orm import Session

from app.api.v1.endpoints.vision import purge_expired_vision_images
from app.core.config import get_settings
from app.db.base import utcnow
from app.models.tickets import TicketAttachment
from app.models.vision import ImageAnalysis
from app.models.voice import VoiceSession, VoiceTranscription
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)


def _make_png(width: int = 32, height: int = 24, color: tuple[int, int, int] = (40, 120, 185)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return buf.getvalue()


def _make_jpeg(width: int = 64, height: int = 48, color: tuple[int, int, int] = (20, 43, 69)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="JPEG", quality=85)
    return buf.getvalue()


def test_vision_config_consent_and_image_validation(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    stu = create_user(
        db,
        email="vis.stu1@rpsit.edu.in",
        role_key="student",
        full_name="Vision Student 1",
        institutional_id="24VS001",
        department_code="IT_NETWORK",
    )
    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    cfg = c_stu.get("/api/v1/vision/config")
    assert cfg.status_code == 200
    assert cfg.json()["data"]["provider_configured"] is False
    assert "api_key" not in cfg.text

    png_bytes = _make_png()

    # Consent required
    no_consent = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "false"},
        files={"file": ("chair.png", png_bytes, "image/png")},
        headers=csrf_headers(csrf),
    )
    assert no_consent.status_code == 422
    assert no_consent.json()["error"]["code"] == "CONSENT_REQUIRED"

    # Empty image rejected
    empty_img = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("empty.png", b"", "image/png")},
        headers=csrf_headers(csrf),
    )
    assert empty_img.status_code == 400

    # SVG / XSS rejected
    svg_img = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("xss.svg", b"<svg><script>alert(1)</script></svg>", "image/svg+xml")},
        headers=csrf_headers(csrf),
    )
    assert svg_img.status_code == 400
    assert svg_img.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

    # Corrupted PNG (valid magic header, broken body) rejected by Pillow verify()
    corrupted = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\rIHDR" + b"broken-corrupt-bytes"
    bad_corrupt = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("corrupt.png", corrupted, "image/png")},
        headers=csrf_headers(csrf),
    )
    assert bad_corrupt.status_code == 400
    assert "corrupted" in bad_corrupt.json()["error"]["message"].lower()

    # Oversized dimension rejected
    monkeypatch.setenv("VISION_MAX_IMAGE_DIMENSION", "100")
    get_settings.cache_clear()
    too_wide = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("huge.png", _make_png(120, 80), "image/png")},
        headers=csrf_headers(csrf),
    )
    assert too_wide.status_code == 400
    assert "dimensions" in too_wide.json()["error"]["message"].lower()

    # Unconfigured provider returns 503 honestly and preserves attachment metadata
    monkeypatch.delenv("VISION_MAX_IMAGE_DIMENSION", raising=False)
    get_settings.cache_clear()
    unconf = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("photo.jpg", _make_jpeg(), "image/jpeg")},
        headers=csrf_headers(csrf),
    )
    assert unconf.status_code == 503
    err = unconf.json()["error"]
    assert err["code"] == "AI_PROVIDER_UNCONFIGURED"
    assert err["details"][0]["analysis_id"]
    assert err["details"][0]["attachment_id"]


def test_vision_provider_classification_uncertain_hallucination_guard_and_errors(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    cm_dept, cm_cat, _ = seed_category_and_location(
        db,
        department_code="CLASSROOM_MAINT",
        category_code="FURNITURE_MAINT",
        category_name="Furniture Maintenance",
    )
    ws_dept, ws_cat, _ = seed_category_and_location(
        db,
        department_code="WATER_SANITATION",
        category_code="PIPE_LEAK",
        category_name="Pipe Leakage",
    )
    stu = create_user(
        db,
        email="vis.ai@rpsit.edu.in",
        role_key="student",
        full_name="Vision AI Student",
        institutional_id="24VS002",
        department_code="IT_NETWORK",
    )

    monkeypatch.setenv("VISION_PROVIDER", "openai")
    monkeypatch.setenv("VISION_API_KEY", "test-vision-secret-key")
    monkeypatch.setenv("VISION_MODEL", "gpt-4o-mini")
    get_settings.cache_clear()

    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    cases = [
        (
            {
                "image_quality": "acceptable",
                "detected_objects": ["classroom chair"],
                "visible_issue": "Possible damaged chair",
                "issue_description": "The backrest appears detached on one side of the chair.",
                "suggested_department_code": "CLASSROOM_MAINT",
                "suggested_category_code": "FURNITURE_MAINT",
                "suggested_priority": None,
                "confidence": None,
                "limitations": [],
            },
            "completed",
            cm_dept.id,
            cm_cat.id,
        ),
        (
            {
                "image_quality": "acceptable",
                "detected_objects": ["water pipe"],
                "visible_issue": "Visible water leakage",
                "issue_description": "Water appears to be dripping from a pipe joint.",
                "suggested_department_code": "WATER_SANITATION",
                "suggested_category_code": "PIPE_LEAK",
                "suggested_priority": "high",
                "confidence": 0.84,
                "limitations": [],
            },
            "completed",
            ws_dept.id,
            ws_cat.id,
        ),
        (
            {
                "image_quality": "unclear",
                "detected_objects": [],
                "visible_issue": None,
                "issue_description": "Image is too blurry to confirm any maintenance defect.",
                "suggested_department_code": None,
                "suggested_category_code": None,
                "suggested_priority": None,
                "confidence": None,
                "limitations": ["Photo is out of focus; please retake in better lighting."],
            },
            "uncertain",
            None,
            None,
        ),
        (
            {
                "image_quality": "acceptable",
                "detected_objects": ["wall"],
                "visible_issue": "Discoloration",
                "issue_description": "Minor wall mark visible.",
                "suggested_department_code": "INVENTED_FAKE_DEPT",
                "suggested_category_code": "FAKE_CAT",
                "suggested_priority": None,
                "confidence": None,
                "limitations": [],
            },
            "uncertain",
            None,
            None,
        ),
    ]

    for mock_json, expected_status, expected_dept_id, expected_cat_id in cases:
        def fake_post(self, url, **kwargs):
            return httpx.Response(
                200,
                request=httpx.Request("POST", url),
                json={"choices": [{"message": {"content": json.dumps(mock_json)}}]},
            )

        monkeypatch.setattr(httpx.Client, "post", fake_post)
        resp = c_stu.post(
            "/api/v1/vision/analyze",
            data={"consent_accepted": "true"},
            files={"file": ("sample.png", _make_png(), "image/png")},
            headers=csrf_headers(csrf),
        )
        assert resp.status_code == 201, resp.text
        data = resp.json()["data"]
        assert data["analysis_status"] == expected_status
        assert data["suggested_department_id"] == expected_dept_id
        assert data["suggested_category_id"] == expected_cat_id
        assert data["requires_user_review"] is True
        assert data["ticket_id"] is None

    # Invalid JSON payload from provider fails cleanly with 502 VISION_INVALID_RESPONSE
    def bad_json_post(self, url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"choices": [{"message": {"content": "not valid json {{"}}]},
        )

    monkeypatch.setattr(httpx.Client, "post", bad_json_post)
    malformed = c_stu.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("malformed.jpg", _make_jpeg(), "image/jpeg")},
        headers=csrf_headers(csrf),
    )
    assert malformed.status_code == 502
    assert malformed.json()["error"]["code"] == "VISION_INVALID_RESPONSE"


def test_multimodal_voice_conflict_timeout_retry_confirmation_idor_and_purge(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    elec_dept, elec_cat, loc = seed_category_and_location(
        db, department_code="ELECTRICAL", category_code="FAN_FAULT_V", category_name="Fan Fault"
    )
    cm_dept, cm_cat, _ = seed_category_and_location(
        db, department_code="CLASSROOM_MAINT", category_code="CHAIR_FIX", category_name="Furniture Repair"
    )
    stu_a = create_user(
        db,
        email="mm.a@rpsit.edu.in",
        role_key="student",
        full_name="Multimodal A",
        institutional_id="24MM01",
        department_code="ELECTRICAL",
    )
    stu_b = create_user(
        db,
        email="mm.b@rpsit.edu.in",
        role_key="student",
        full_name="Multimodal B",
        institutional_id="24MM02",
        department_code="ELECTRICAL",
    )

    monkeypatch.setenv("VISION_PROVIDER", "groq")
    monkeypatch.setenv("VISION_API_KEY", "test-groq-vision-key")
    monkeypatch.setenv("VISION_MODEL", "qwen/qwen3.8-27b")
    get_settings.cache_clear()

    # Seed a voice transcription belonging to stu_a suggesting ELECTRICAL
    sess = VoiceSession(
        user_id=stu_a.id,
        consent_accepted=True,
        status="confirmed",
        expires_at=utcnow() + timedelta(hours=24),
    )
    db.add(sess)
    db.flush()
    voice_tx = VoiceTranscription(
        voice_session_id=sess.id,
        user_id=stu_a.id,
        provider="groq",
        model="whisper-large-v3",
        requested_language_mode="ta",
        detected_language="mixed",
        raw_transcript="இந்த Fan ரொம்ப நாளா வேலை செய்யல.",
        edited_transcript="இந்த Fan ரொம்ப நாளா வேலை செய்யல.",
        extracted_json={"suggested_department_id": elec_dept.id, "suggested_category_id": elec_cat.id},
        processing_status="confirmed",
        confirmed_at=utcnow(),
    )
    db.add(voice_tx)
    db.commit()

    c_a = make_client(isolated_env)
    _, a_csrf = login_client(c_a, stu_a.email)
    c_b = make_client(isolated_env)
    _, b_csrf = login_client(c_b, stu_b.email)

    # 1. Timeout preserves uploaded photo for retry
    def timeout_post(self, url, **kwargs):
        raise httpx.ReadTimeout("Simulated vision timeout")

    monkeypatch.setattr(httpx.Client, "post", timeout_post)
    timed_out = c_a.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true", "voice_transcription_id": voice_tx.id},
        files={"file": ("retry.png", _make_png(), "image/png")},
        headers=csrf_headers(a_csrf),
    )
    assert timed_out.status_code == 504
    assert timed_out.json()["error"]["code"] == "AI_PROVIDER_TIMEOUT"
    va_id = timed_out.json()["error"]["details"][0]["analysis_id"]
    att_id = timed_out.json()["error"]["details"][0]["attachment_id"]

    # Cross-user IDOR denied (404)
    assert c_b.get(f"/api/v1/vision/analysis/{va_id}").status_code == 404
    assert c_b.post(
        f"/api/v1/vision/analysis/{va_id}/confirm",
        json={"edited_description": "Tamper"},
        headers=csrf_headers(b_csrf),
    ).status_code == 404
    assert c_b.delete(f"/api/v1/vision/analysis/{va_id}", headers=csrf_headers(b_csrf)).status_code == 404

    # 2. Retry succeeds and detects conflict between voice (Electrical) and image (Classroom Maintenance)
    def conflict_post(self, url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "image_quality": "acceptable",
                                    "detected_objects": ["damaged chair"],
                                    "visible_issue": "Damaged chair frame",
                                    "issue_description": "The chair leg looks bent.",
                                    "suggested_department_code": "CLASSROOM_MAINT",
                                    "suggested_category_code": "CHAIR_FIX",
                                    "suggested_priority": None,
                                    "confidence": None,
                                    "limitations": [],
                                }
                            )
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(httpx.Client, "post", conflict_post)
    retried = c_a.post(
        f"/api/v1/vision/analysis/{va_id}/retry",
        headers=csrf_headers(a_csrf),
    )
    assert retried.status_code == 200
    merge = retried.json()["data"]["multimodal_merge"]
    assert merge is not None
    assert merge["has_conflict"] is True
    assert merge["preserved_voice_transcript"] == "இந்த Fan ரொம்ப நாளா வேலை செய்யல."
    assert merge["vision_suggested_department"] == cm_dept.name
    assert merge["voice_suggested_department"] == elec_dept.name

    # 3. Unconfirmed vision analysis blocks ticket creation (422 AI_CONFIRMATION_REQUIRED)
    blocked = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Classroom issue report",
            "description": merge["combined_draft_description"],
            "department_id": cm_dept.id,
            "category_id": cm_cat.id,
            "location_id": loc.id,
            "input_channel": "mixed",
            "input_language": "mixed",
            "ai_assisted": True,
            "user_confirmed_ai": True,
            "source_ai_log_id": voice_tx.id,
            "source_vision_analysis_ids": [va_id],
            "draft_attachment_ids": [att_id],
        },
        headers=csrf_headers(a_csrf),
    )
    assert blocked.status_code == 422
    assert blocked.json()["error"]["code"] == "AI_CONFIRMATION_REQUIRED"

    # 4. Confirm edited vision draft & submit ticket
    confirmed = c_a.post(
        f"/api/v1/vision/analysis/{va_id}/confirm",
        json={
            "edited_description": "Bent chair leg next to non-working fan.",
            "suggested_department_id": cm_dept.id,
            "suggested_category_id": cm_cat.id,
        },
        headers=csrf_headers(a_csrf),
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["data"]["analysis_status"] == "confirmed"

    submitted = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Bent chair and fan issue",
            "description": "இந்த Fan ரொம்ப நாளா வேலை செய்யல.\n\nBent chair leg next to non-working fan.",
            "department_id": cm_dept.id,
            "category_id": cm_cat.id,
            "location_id": loc.id,
            "input_channel": "mixed",
            "input_language": "mixed",
            "ai_assisted": True,
            "user_confirmed_ai": True,
            "source_ai_log_id": voice_tx.id,
            "source_vision_analysis_ids": [va_id],
            "draft_attachment_ids": [att_id],
        },
        headers=csrf_headers(a_csrf),
    )
    assert submitted.status_code == 201
    ticket_id = submitted.json()["data"]["id"]

    # Linked analysis cannot be deleted (409)
    assert c_a.delete(f"/api/v1/vision/analysis/{va_id}", headers=csrf_headers(a_csrf)).status_code == 409
    att_row = db.get(TicketAttachment, att_id)
    assert att_row is not None and att_row.ticket_id == ticket_id and att_row.expires_at is None

    # 5. Deleting an unsubmitted analysis purges raw image file from private storage
    temp_fail = c_a.post(
        "/api/v1/vision/analyze",
        data={"consent_accepted": "true"},
        files={"file": ("discard.png", _make_png(), "image/png")},
        headers=csrf_headers(a_csrf),
    )
    assert temp_fail.status_code == 201
    del_va_id = temp_fail.json()["data"]["id"]
    del_att_id = temp_fail.json()["data"]["attachment_id"]
    del_att = db.get(TicketAttachment, del_att_id)
    assert del_att is not None
    stored_path = isolated_env["storage_dir"] / del_att.storage_key
    assert stored_path.exists()

    del_resp = c_a.delete(f"/api/v1/vision/analysis/{del_va_id}", headers=csrf_headers(a_csrf))
    assert del_resp.status_code == 200
    assert del_resp.json()["data"]["image_purged"] is True
    assert not stored_path.exists()

    # 6. Retention purge removes expired unattached analysis
    exp_row = ImageAnalysis(
        user_id=stu_a.id,
        provider="groq",
        model="qwen/qwen3.8-27b",
        analysis_status="completed",
        expires_at=utcnow() - timedelta(hours=1),
    )
    db.add(exp_row)
    db.commit()
    purge_expired_vision_images(db)
    assert db.get(ImageAnalysis, exp_row.id) is None

    # 7. Manual complaint fallback still works
    manual = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Manual complaint without vision",
            "description": "Submitted purely through the standard text form.",
            "department_id": elec_dept.id,
            "category_id": elec_cat.id,
            "location_id": loc.id,
        },
        headers=csrf_headers(a_csrf),
    )
    assert manual.status_code == 201
