from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class ImageAnalysis(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Stores private image analysis metadata and user-confirmed AI vision drafts."""

    __tablename__ = "image_analyses"
    __table_args__ = (
        Index("ix_image_analyses_user_created", "user_id", "created_at"),
        Index("ix_image_analyses_expires_at", "expires_at"),
    )

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    attachment_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("ticket_attachments.id", ondelete="SET NULL"), nullable=True, index=True
    )
    ticket_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("tickets.id", ondelete="SET NULL"), nullable=True, index=True
    )
    voice_transcription_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("voice_transcriptions.id", ondelete="SET NULL"), nullable=True
    )
    provider: Mapped[str] = mapped_column(String(40), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    analysis_status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)
    image_quality: Mapped[str | None] = mapped_column(String(24), nullable=True)
    image_width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    detected_objects_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    visible_issue: Mapped[str | None] = mapped_column(String(255), nullable=True)
    issue_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    edited_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    suggested_department_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True
    )
    suggested_category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    suggested_priority: Mapped[str | None] = mapped_column(String(20), nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    limitations_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    multimodal_merge_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    user_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
