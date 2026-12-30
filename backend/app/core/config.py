from __future__ import annotations

import secrets
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    app_name: str = "RPSIT CONNECT"
    app_env: Literal["development", "test", "staging", "production"] = "development"
    app_debug: bool = False
    api_v1_prefix: str = "/api/v1"
    log_level: str = "INFO"

    # CORS / URLs / Trusted Hosts
    frontend_url: str = "http://localhost:5173"
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    trusted_hosts: str = "*"

    # Database (PostgreSQL in production; override DATABASE_URL for isolated tests)
    database_url: str = "postgresql+psycopg://rpsit_app:CHANGE_ME_STRONG_DB_PASSWORD@localhost:5432/rpsit_connect"
    db_pool_size: int = 10
    db_max_overflow: int = 20

    # Security & Sessions
    jwt_secret_key: str = Field(default_factory=lambda: secrets.token_urlsafe(48))
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 7
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    cookie_domain: str | None = None
    password_min_length: int = 8
    login_max_failed_attempts: int = 5
    login_lockout_minutes: int = 15

    # Rate Limiting
    rate_limit_enabled: bool = True
    rate_limit_default_per_minute: int = 120
    rate_limit_auth_per_minute: int = 15
    rate_limit_voice_per_minute: int = 12
    rate_limit_vision_per_minute: int = 12
    rate_limit_classify_per_minute: int = 20

    # Private File Storage
    storage_provider: Literal["local_private", "s3"] = "local_private"
    storage_local_root: str = str(BACKEND_DIR / ".private_storage")
    storage_signed_url_ttl_seconds: int = 120
    storage_signing_secret: str = Field(default_factory=lambda: secrets.token_urlsafe(48))
    max_image_upload_mb: int = 10
    max_audio_upload_mb: int = 15
    max_attachments_per_ticket: int = 5

    # Email (disabled unless configured — never fakes delivery)
    email_enabled: bool = False
    email_provider: Literal["smtp", "brevo", "resend", "apps_script"] = "smtp"
    email_api_key: str = ""
    email_webhook_url: str = ""
    email_webhook_secret: str = ""
    email_from_name: str = "RPSIT CONNECT"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_use_tls: bool = True
    smtp_username: str = ""
    smtp_password: str = ""
    email_from_address: str = ""

    # Duty Response Reminder Window (minutes)
    duty_response_timeout_minutes: int = 3

    # Web Push / VAPID (disabled unless configured — never fakes delivery)
    push_enabled: bool = False
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = ""
    notification_max_retries: int = 3
    notification_retention_days: int = 90

    # AI & Speech Recognition Providers (Draft-Only — Never Silently Submits)
    ai_enabled: bool = False
    speech_provider: Literal["none", "groq", "openai", "openai_compatible"] = Field(
        default="none",
        validation_alias=AliasChoices("SPEECH_PROVIDER", "AI_STT_PROVIDER"),
    )
    speech_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("SPEECH_API_KEY", "AI_STT_API_KEY"),
    )
    speech_model: str = Field(
        default="whisper-large-v3",
        validation_alias=AliasChoices("SPEECH_MODEL", "AI_STT_MODEL"),
    )
    speech_base_url: str = Field(
        default="",
        validation_alias=AliasChoices("SPEECH_BASE_URL", "AI_STT_BASE_URL"),
    )
    speech_language_mode: Literal["auto", "en", "ta", "tanglish"] = "auto"
    speech_timeout_seconds: int = 30
    speech_max_duration_seconds: int = 180
    voice_audio_retention_hours: int = 24
    voice_low_confidence_threshold: float = 0.65

    # Optional LLM Structured Extraction (falls back to deterministic catalog matching when unset)
    llm_provider: Literal["none", "groq", "openai", "openai_compatible"] = Field(
        default="none",
        validation_alias=AliasChoices("LLM_PROVIDER", "AI_LLM_PROVIDER"),
    )
    llm_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("LLM_API_KEY", "AI_LLM_API_KEY"),
    )
    llm_model: str = Field(
        default="llama-3.3-70b-versatile",
        validation_alias=AliasChoices("LLM_MODEL", "AI_LLM_MODEL"),
    )
    llm_base_url: str = Field(
        default="",
        validation_alias=AliasChoices("LLM_BASE_URL", "AI_LLM_BASE_URL"),
    )
    llm_timeout_seconds: int = 20

    # Vision Image Analysis Provider (Evidence-Based Drafts Only)
    vision_provider: Literal["none", "openai", "groq", "openai_compatible"] = Field(
        default="none",
        validation_alias=AliasChoices("VISION_PROVIDER", "AI_VISION_PROVIDER"),
    )
    vision_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("VISION_API_KEY", "AI_VISION_API_KEY"),
    )
    vision_model: str = Field(
        default="gpt-4o-mini",
        validation_alias=AliasChoices("VISION_MODEL", "AI_VISION_MODEL"),
    )
    vision_base_url: str = Field(
        default="",
        validation_alias=AliasChoices("VISION_BASE_URL", "AI_VISION_BASE_URL"),
    )
    vision_timeout_seconds: int = 30
    vision_max_image_size_mb: int = Field(
        default=10,
        validation_alias=AliasChoices("VISION_MAX_IMAGE_SIZE", "MAX_IMAGE_UPLOAD_MB"),
    )
    vision_max_image_dimension: int = 8192
    vision_image_retention_hours: int = 24

    # Centralized AI Complaint Classification Provider (falls back to LLM_* env vars when unset)
    classifier_provider: Literal["none", "openai", "groq", "openai_compatible"] = Field(
        default="none",
        validation_alias=AliasChoices("CLASSIFIER_PROVIDER", "LLM_PROVIDER", "AI_LLM_PROVIDER"),
    )
    classifier_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("CLASSIFIER_API_KEY", "LLM_API_KEY", "AI_LLM_API_KEY"),
    )
    classifier_model: str = Field(
        default="llama-3.3-70b-versatile",
        validation_alias=AliasChoices("CLASSIFIER_MODEL", "LLM_MODEL", "AI_LLM_MODEL"),
    )
    classifier_base_url: str = Field(
        default="",
        validation_alias=AliasChoices("CLASSIFIER_BASE_URL", "LLM_BASE_URL", "AI_LLM_BASE_URL"),
    )
    classifier_timeout_seconds: int = Field(
        default=25,
        validation_alias=AliasChoices("CLASSIFIER_TIMEOUT_SECONDS", "LLM_TIMEOUT_SECONDS"),
    )
    classifier_max_input_chars: int = 4000

    # Intelligence & Workflow Automation Scheduler (disabled by default in dev/test)
    intelligence_scheduler_enabled: bool = False
    intelligence_schedule_interval_minutes: int = 60

    # Student onboarding policy (requires explicit admin approval before open signup)
    allow_student_registration_requests: bool = True

    @property
    def cors_origins_list(self) -> list[str]:
        return [item.strip() for item in self.allowed_origins.split(",") if item.strip()]

    @property
    def trusted_hosts_list(self) -> list[str]:
        return [item.strip() for item in self.trusted_hosts.split(",") if item.strip()]

    @model_validator(mode="after")
    def validate_production_safety(self) -> "Settings":
        if self.database_url.startswith("postgres://"):
            self.database_url = "postgresql+psycopg://" + self.database_url[len("postgres://") :]
        elif self.database_url.startswith("postgresql://"):
            self.database_url = "postgresql+psycopg://" + self.database_url[len("postgresql://") :]

        if self.app_env == "production":
            if self.app_debug:
                raise ValueError("APP_DEBUG must be false in production.")
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be true in production.")
            if "CHANGE_ME" in self.jwt_secret_key or len(self.jwt_secret_key) < 32:
                raise ValueError("JWT_SECRET_KEY must be a strong secret in production.")
            if "CHANGE_ME" in self.storage_signing_secret or len(self.storage_signing_secret) < 32:
                raise ValueError("STORAGE_SIGNING_SECRET must be a strong secret in production.")
            if "*" in self.cors_origins_list:
                raise ValueError("Wildcard CORS origins are forbidden in production.")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
