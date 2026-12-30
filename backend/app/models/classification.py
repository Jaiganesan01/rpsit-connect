from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class ComplaintClassification(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Stores centralized multilingual/multimodal complaint classification history & human review."""

    __tablename__ = "complaint_classifications"
    __table_args__ = (
        Index("ix_classifications_user_created", "user_id", "created_at"),
        Index("ix_classifications_status_conf", "classification_status", "confidence_level"),
        Index("ix_classifications_ticket_id", "ticket_id"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    ticket_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True
    )
    voice_transcription_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("voice_transcriptions.id", ondelete="SET NULL"), nullable=True
    )
    vision_analysis_ids_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)

    input_sources_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    input_language: Mapped[str] = mapped_column(String(20), default="uncertain", nullable=False)
    original_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    original_voice_transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    original_vision_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    location_context: Mapped[str | None] = mapped_column(String(255), nullable=True)

    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    classification_status: Mapped[str] = mapped_column(String(36), default="pending", nullable=False)
    confidence_level: Mapped[str] = mapped_column(String(32), default="insufficient_information", nullable=False)
    safety_flag: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    safety_note: Mapped[str | None] = mapped_column(Text, nullable=True)

    # AI-suggested values (kept strictly separate from final human-confirmed values)
    suggested_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    suggested_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    suggested_department_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    suggested_category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    suggested_subcategory_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    suggested_priority: Mapped[str | None] = mapped_column(String(20), nullable=True)
    priority_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    missing_information_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    follow_up_questions_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    uncertainties_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    contradictions_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)

    # Human-reviewed / confirmed / overridden values
    review_status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    confirmed_title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    confirmed_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_department_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_subcategory_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    confirmed_priority: Mapped[str | None] = mapped_column(String(20), nullable=True)
    reviewer_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    correction_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    error_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)


class ClassificationFeedback(Base, UUIDPrimaryKeyMixin):
    """Tracks user and admin accuracy feedback on AI complaint classifications."""

    __tablename__ = "classification_feedback"
    __table_args__ = (
        Index("ix_classification_feedback_class_id", "classification_id"),
    )

    classification_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("complaint_classifications.id", ondelete="CASCADE"), nullable=False
    )
    submitted_by: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    was_accurate: Mapped[bool] = mapped_column(Boolean, nullable=False)
    error_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
