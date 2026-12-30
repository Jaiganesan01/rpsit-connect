from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class VoiceSession(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """User-scoped voice recording session enforcing consent and bounded audio retention."""

    __tablename__ = "voice_sessions"
    __table_args__ = (
        Index("ix_voice_sessions_user_status", "user_id", "status"),
        Index("ix_voice_sessions_expires_at", "expires_at"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    attachment_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("ticket_attachments.id", ondelete="SET NULL"), nullable=True
    )
    language_preference: Mapped[str] = mapped_column(String(20), default="auto", nullable=False)
    consent_accepted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class VoiceTranscription(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Speech-to-text transcription and structured extraction record requiring human confirmation."""

    __tablename__ = "voice_transcriptions"
    __table_args__ = (
        Index("ix_voice_transcriptions_user_created", "user_id", "created_at"),
        Index("ix_voice_transcriptions_session", "voice_session_id"),
    )

    voice_session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("voice_sessions.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    attachment_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("ticket_attachments.id", ondelete="SET NULL"), nullable=True
    )
    ticket_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True, index=True
    )
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    requested_language_mode: Mapped[str] = mapped_column(String(20), default="auto", nullable=False)
    detected_language: Mapped[str] = mapped_column(String(20), default="uncertain", nullable=False)
    raw_transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    edited_transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    confidence_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    low_confidence: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    uncertain_segments_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    extracted_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    processing_status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)
    error_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
