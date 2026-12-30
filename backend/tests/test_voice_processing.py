from __future__ import annotations

import json
from datetime import timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.endpoints.voice import purge_expired_voice_audio
from app.core.config import get_settings
from app.db.base import utcnow
from app.models.tickets import TicketAttachment
from app.models.voice import VoiceSession, VoiceTranscription
from tests.conftest import (
    create_user,
    csrf_headers,
    login_client,
    make_client,
    seed_category_and_location,
)

# Valid minimal WebM EBML magic header + audio bytes
VALID_WEBM_AUDIO = b"\x1a\x45\xdf\xa3" + b"\x01\x42\x86\x81\x01\x42\xf7\x81\x01" + b"\x00" * 128


def _make_mock_transport(handler):
    return httpx.MockTransport(handler)


def test_voice_config_consent_and_audio_validation(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    stu = create_user(
        db,
        email="voice.stu1@rpsit.edu.in",
        role_key="student",
        full_name="Voice Student 1",
        institutional_id="24VC001",
        department_code="IT_NETWORK",
    )
    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    cfg = c_stu.get("/api/v1/voice/config")
    assert cfg.status_code == 200
    assert cfg.json()["data"]["provider_configured"] is False
    assert "api_key" not in cfg.text

    # Consent required on session creation
    no_consent = c_stu.post(
        "/api/v1/voice/sessions",
        json={"language_preference": "auto", "consent_accepted": False},
        headers=csrf_headers(csrf),
    )
    assert no_consent.status_code == 422
    assert no_consent.json()["error"]["code"] == "CONSENT_REQUIRED"

    # Empty audio rejected
    empty_audio = c_stu.post(
        "/api/v1/voice/transcriptions",
        data={"language_hint": "auto", "consent_accepted": "true"},
        files={"file": ("empty.webm", b"", "audio/webm")},
        headers=csrf_headers(csrf),
    )
    assert empty_audio.status_code == 400

    # Spoofed MIME / unsupported content rejected
    bad_audio = c_stu.post(
        "/api/v1/voice/transcriptions",
        data={"language_hint": "auto", "consent_accepted": "true"},
        files={"file": ("evil.webm", b"<html><script>alert(1)</script></html>", "audio/webm")},
        headers=csrf_headers(csrf),
    )
    assert bad_audio.status_code == 400
    assert bad_audio.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

    # Excess duration rejected
    too_long = c_stu.post(
        "/api/v1/voice/transcriptions",
        data={"language_hint": "auto", "consent_accepted": "true", "duration_seconds": "999"},
        files={"file": ("long.webm", VALID_WEBM_AUDIO, "audio/webm")},
        headers=csrf_headers(csrf),
    )
    assert too_long.status_code == 422
    assert too_long.json()["error"]["code"] == "AUDIO_TOO_LONG"

    # Provider unconfigured preserves private audio and returns helpful error + retry metadata
    unconf = c_stu.post(
        "/api/v1/voice/transcriptions",
        data={"language_hint": "auto", "consent_accepted": "true", "duration_seconds": "6"},
        files={"file": ("clip.webm", VALID_WEBM_AUDIO, "audio/webm")},
        headers=csrf_headers(csrf),
    )
    assert unconf.status_code == 503
    err_data = unconf.json()["error"]
    assert err_data["code"] == "AI_PROVIDER_UNCONFIGURED"
    assert err_data["details"][0]["transcription_id"]
    assert err_data["details"][0]["session_id"]


def test_multilingual_transcription_tamil_english_tanglish_mixed_and_low_confidence(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    seed_category_and_location(db, department_code="ELECTRICAL", category_code="FAN_REPAIR", category_name="Fan Maintenance")
    seed_category_and_location(db, department_code="IT_NETWORK", category_code="WIFI_ISSUE", category_name="Wi-Fi Network")

    stu = create_user(
        db,
        email="voice.multi@rpsit.edu.in",
        role_key="student",
        full_name="Multilingual Student",
        institutional_id="24VC002",
        department_code="IT_NETWORK",
    )
    monkeypatch.setenv("SPEECH_PROVIDER", "groq")
    monkeypatch.setenv("SPEECH_API_KEY", "test-mocked-speech-key")
    monkeypatch.setenv("SPEECH_MODEL", "whisper-large-v3")
    get_settings.cache_clear()

    c_stu = make_client(isolated_env)
    _, csrf = login_client(c_stu, stu.email)

    samples = [
        (
            "ta",
            {"text": "எங்க கிளாஸ்ல ஃபேன் வேலை செய்யல. அதை சரி பண்ணுங்க.", "language": "tamil", "duration": 4.2, "segments": [{"start": 0.0, "end": 4.2, "text": "எங்க கிளாஸ்ல ஃபேன் வேலை செய்யல.", "avg_logprob": -0.18, "no_speech_prob": 0.02}]},
            "ta",
            "Electrical",
            False,
        ),
        (
            "en",
            {"text": "The Wi-Fi connection is not working in my classroom on second floor.", "language": "english", "duration": 5.0, "segments": [{"start": 0.0, "end": 5.0, "text": "The Wi-Fi connection is not working in my classroom on second floor.", "avg_logprob": -0.12, "no_speech_prob": 0.01}]},
            "en",
            "IT & Network",
            False,
        ),
        (
            "tanglish",
            {"text": "Enga classroom la fan work aagala. Please repair pannunga.", "language": "english", "duration": 4.8, "segments": [{"start": 0.0, "end": 4.8, "text": "Enga classroom la fan work aagala. Please repair pannunga.", "avg_logprob": -0.22, "no_speech_prob": 0.03}]},
            "tanglish",
            "Electrical",
            False,
        ),
        (
            "auto",
            {"text": "எங்க lab-ல internet connection ரொம்ப slow-ஆ இருக்கு.", "language": "tamil", "duration": 4.1, "segments": [{"start": 0.0, "end": 4.1, "text": "எங்க lab-ல internet connection ரொம்ப slow-ஆ இருக்கு.", "avg_logprob": -0.85, "no_speech_prob": 0.25}]},
            "mixed",
            "IT & Network",
            True,
        ),
    ]

    for lang_hint, mock_payload, expected_lang, expected_dept, expected_low_conf in samples:
        def fake_post(self, url, **kwargs):
            req = httpx.Request("POST", url)
            return httpx.Response(200, request=req, json=mock_payload)

        monkeypatch.setattr(httpx.Client, "post", fake_post)

        resp = c_stu.post(
            "/api/v1/voice/transcriptions",
            data={"language_hint": lang_hint, "consent_accepted": "true", "duration_seconds": "5"},
            files={"file": ("voice.webm", VALID_WEBM_AUDIO, "audio/webm")},
            headers=csrf_headers(csrf),
        )
        assert resp.status_code == 201, resp.text
        data = resp.json()["data"]
        assert data["detected_language"] == expected_lang
        assert data["low_confidence"] is expected_low_conf
        assert data["requires_user_confirmation"] is True
        assert data["extracted_fields"]["suggested_department_name"] == expected_dept
        # Never auto-submits a ticket or invents priority/buildings
        assert data["ticket_id"] is None
        assert data["extracted_fields"]["priority_recommendation"] is None
        if expected_low_conf:
            assert data["processing_status"] == "review_required"
            assert len(data["uncertain_segments"]) == 1


def test_timeout_retry_confirmation_ticket_link_ownership_and_audio_deletion(
    isolated_env: dict[str, Path], db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    dept, cat, loc = seed_category_and_location(db, department_code="IT_NETWORK")
    stu_a = create_user(
        db,
        email="voice.a@rpsit.edu.in",
        role_key="student",
        full_name="Student A",
        institutional_id="24VA01",
        department_code="IT_NETWORK",
    )
    stu_b = create_user(
        db,
        email="voice.b@rpsit.edu.in",
        role_key="student",
        full_name="Student B",
        institutional_id="24VB01",
        department_code="IT_NETWORK",
    )
    monkeypatch.setenv("SPEECH_PROVIDER", "openai")
    monkeypatch.setenv("SPEECH_API_KEY", "test-openai-speech-key")
    monkeypatch.setenv("SPEECH_MODEL", "whisper-1")
    get_settings.cache_clear()

    c_a = make_client(isolated_env)
    _, a_csrf = login_client(c_a, stu_a.email)
    c_b = make_client(isolated_env)
    _, b_csrf = login_client(c_b, stu_b.email)

    # 1. Timeout failure preserves stored audio for safe retry
    def timeout_post(self, url, **kwargs):
        raise httpx.ReadTimeout("Simulated STT timeout")

    monkeypatch.setattr(httpx.Client, "post", timeout_post)
    timed_out = c_a.post(
        "/api/v1/voice/transcriptions",
        data={"language_hint": "auto", "consent_accepted": "true", "duration_seconds": "4"},
        files={"file": ("retry-clip.webm", VALID_WEBM_AUDIO, "audio/webm")},
        headers=csrf_headers(a_csrf),
    )
    assert timed_out.status_code == 504
    assert timed_out.json()["error"]["code"] == "AI_PROVIDER_TIMEOUT"
    tx_id = timed_out.json()["error"]["details"][0]["transcription_id"]
    sess_id = timed_out.json()["error"]["details"][0]["session_id"]

    # Cross-user access denied (404)
    assert c_b.get(f"/api/v1/voice/transcriptions/{tx_id}").status_code == 404
    assert c_b.post(
        f"/api/v1/voice/transcriptions/{tx_id}/confirm",
        json={"confirmed_transcript": "Hijack attempt text here"},
        headers=csrf_headers(b_csrf),
    ).status_code == 404
    assert c_b.delete(f"/api/v1/voice/sessions/{sess_id}", headers=csrf_headers(b_csrf)).status_code == 404

    # 2. Retry succeeds when provider responds
    def ok_post(self, url, **kwargs):
        req = httpx.Request("POST", url)
        return httpx.Response(
            200,
            request=req,
            json={
                "text": "Projector in second floor room 204 is not turning on.",
                "language": "english",
                "duration": 4.0,
                "segments": [{"start": 0.0, "end": 4.0, "text": "Projector in second floor room 204 is not turning on.", "avg_logprob": -0.1, "no_speech_prob": 0.01}],
            },
        )

    monkeypatch.setattr(httpx.Client, "post", ok_post)
    retried = c_a.post(
        f"/api/v1/voice/transcriptions/{tx_id}/retry",
        json={"language_hint": "en"},
        headers=csrf_headers(a_csrf),
    )
    assert retried.status_code == 200
    assert retried.json()["data"]["processing_status"] == "completed"
    att_id = retried.json()["data"]["attachment_id"]

    # 3. Attempting to submit ticket with unconfirmed voice transcription fails 422
    unconfirmed_submit = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Projector in room 204 broken",
            "description": "Projector in second floor room 204 is not turning on.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "input_language": "en",
            "input_channel": "voice",
            "ai_assisted": True,
            "user_confirmed_ai": True,
            "source_ai_log_id": tx_id,
            "draft_attachment_ids": [att_id],
        },
        headers=csrf_headers(a_csrf),
    )
    assert unconfirmed_submit.status_code == 422
    assert unconfirmed_submit.json()["error"]["code"] == "AI_CONFIRMATION_REQUIRED"

    # 4. Confirm edited transcript, then submit complaint
    confirmed = c_a.post(
        f"/api/v1/voice/transcriptions/{tx_id}/confirm",
        json={"confirmed_transcript": "Projector in second floor room 204 has no power.", "confirmed_language": "en"},
        headers=csrf_headers(a_csrf),
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["data"]["processing_status"] == "confirmed"
    assert confirmed.json()["data"]["ticket_id"] is None

    submitted = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Projector in room 204 has no power",
            "description": "Projector in second floor room 204 has no power.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
            "input_language": "en",
            "input_channel": "voice",
            "ai_assisted": True,
            "user_confirmed_ai": True,
            "source_ai_log_id": tx_id,
            "draft_attachment_ids": [att_id],
        },
        headers=csrf_headers(a_csrf),
    )
    assert submitted.status_code == 201
    ticket_id = submitted.json()["data"]["id"]
    assert len(submitted.json()["data"]["attachments"]) == 1

    # Verify DB link cleared draft expiry on attachment & linked transcription
    tx_row = db.get(VoiceTranscription, tx_id)
    att_row = db.get(TicketAttachment, att_id)
    assert tx_row is not None and tx_row.ticket_id == ticket_id
    assert att_row is not None and att_row.ticket_id == ticket_id and att_row.expires_at is None

    # 5. Manual text-only fallback still works cleanly
    manual = c_a.post(
        "/api/v1/tickets",
        json={
            "title": "Manual fallback complaint",
            "description": "Submitted manually without using voice recognition.",
            "department_id": dept.id,
            "category_id": cat.id,
            "location_id": loc.id,
        },
        headers=csrf_headers(a_csrf),
    )
    assert manual.status_code == 201

    # 6. Deleting an unsubmitted voice session purges raw audio bytes from private storage
    def empty_post(self, url, **kwargs):
        return httpx.Response(200, request=httpx.Request("POST", url), json={"text": ""})

    monkeypatch.setattr(httpx.Client, "post", empty_post)
    temp_fail = c_a.post(
        "/api/v1/voice/transcriptions",
        data={"language_hint": "auto", "consent_accepted": "true"},
        files={"file": ("discard.webm", VALID_WEBM_AUDIO, "audio/webm")},
        headers=csrf_headers(a_csrf),
    )
    assert temp_fail.status_code == 422
    discard_sess_id = temp_fail.json()["error"]["details"][0]["session_id"]
    discard_att_id = temp_fail.json()["error"]["details"][0]["attachment_id"]
    att_obj = db.get(TicketAttachment, discard_att_id)
    assert att_obj is not None
    stored_path = isolated_env["storage_dir"] / att_obj.storage_key
    assert stored_path.exists()

    del_resp = c_a.delete(f"/api/v1/voice/sessions/{discard_sess_id}", headers=csrf_headers(a_csrf))
    assert del_resp.status_code == 200
    assert del_resp.json()["data"]["audio_purged"] is True
    assert not stored_path.exists()

    # 7. Retention purge cleans up expired unattached sessions
    sess_expired = VoiceSession(
        user_id=stu_a.id,
        consent_accepted=True,
        status="active",
        expires_at=utcnow() - timedelta(hours=2),
    )
    db.add(sess_expired)
    db.commit()
    purge_expired_voice_audio(db)
    db.refresh(sess_expired)
    assert sess_expired.status == "expired"
