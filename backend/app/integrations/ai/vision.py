from __future__ import annotations

import base64
import json
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx
from pydantic import BaseModel, Field

from app.core.config import Settings

VISION_CHAT_URLS = {
    "openai": "https://api.openai.com/v1/chat/completions",
    "groq": "https://api.groq.com/openai/v1/chat/completions",
}

VISION_DEFAULT_MODELS = {
    "openai": "gpt-4o-mini",
    "groq": "qwen/qwen3.8-27b",
}


class VisionProviderError(Exception):
    def __init__(self, *, code: str, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class VisionProviderSchema(BaseModel):
    image_quality: str = Field(default="acceptable", pattern="^(acceptable|unclear|unreadable)$")
    detected_objects: list[str] = Field(default_factory=list, max_length=15)
    visible_issue: str | None = Field(default=None, max_length=255)
    issue_description: str = Field(default="", max_length=2000)
    suggested_department_code: str | None = Field(default=None, max_length=60)
    suggested_category_code: str | None = Field(default=None, max_length=60)
    suggested_priority: str | None = Field(default=None, pattern="^(low|medium|high|critical)$")
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    limitations: list[str] = Field(default_factory=list, max_length=10)


@dataclass(frozen=True)
class VisionAnalysisResult:
    provider: str
    model: str
    analysis_status: str  # completed | uncertain
    image_quality: str  # acceptable | unclear | unreadable
    detected_objects: list[str] = field(default_factory=list)
    visible_issue: str | None = None
    issue_description: str = ""
    suggested_department_code: str | None = None
    suggested_category_code: str | None = None
    suggested_priority: str | None = None
    confidence: float | None = None
    limitations: list[str] = field(default_factory=list)


class VisionAnalysisProvider(Protocol):
    def analyze(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        catalog: list[dict[str, Any]],
    ) -> VisionAnalysisResult: ...


class OpenAICompatibleVisionProvider:
    """
    Multimodal vision integration via OpenAI-compatible Chat Completions (/v1/chat/completions)
    using Base64 Data URLs and forced JSON schema output.
    """

    def __init__(
        self,
        *,
        provider_name: str,
        api_key: str,
        model: str,
        base_url: str,
        timeout_seconds: int = 30,
    ) -> None:
        self.provider_name = provider_name
        self.api_key = api_key
        self.model = model
        self.base_url = base_url
        self.timeout_seconds = timeout_seconds

    def analyze(
        self,
        *,
        image_bytes: bytes,
        mime_type: str,
        catalog: list[dict[str, Any]],
    ) -> VisionAnalysisResult:
        if not self.api_key:
            raise VisionProviderError(
                code="AI_PROVIDER_UNCONFIGURED",
                message="Vision AI provider API credentials are not configured.",
                status_code=503,
            )

        b64 = base64.b64encode(image_bytes).decode("ascii")
        data_url = f"data:{mime_type};base64,{b64}"

        system_prompt = (
            "You are a cautious campus facility inspection assistant. Analyze ONLY what is clearly visible in the image. "
            "Never assume a defect if the image is blurry, dark, occluded, or shows no maintenance problem—instead set "
            "image_quality='unclear' or visible_issue=null and explain in limitations. "
            "Never invent campus building names, room numbers, or unsupported severity/priority. "
            "Select suggested_department_code and suggested_category_code ONLY from the provided catalog JSON, or null if uncertain. "
            "Do not invent arbitrary confidence numbers; omit or return null if uncertain. "
            "Return strict JSON matching keys: image_quality (acceptable|unclear|unreadable), detected_objects (string[]), "
            "visible_issue (string|null), issue_description (string), suggested_department_code (string|null), "
            "suggested_category_code (string|null), suggested_priority (low|medium|high|critical|null), "
            "confidence (number 0..1 or null), limitations (string[])."
        )

        image_url_obj: dict[str, Any] = {"url": data_url}
        if self.provider_name == "openai":
            image_url_obj["detail"] = "auto"

        payload = {
            "model": self.model,
            "temperature": 0.0,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": (
                                "Inspect this campus photograph strictly for visible maintenance or facility issues. "
                                f"Active service catalog (JSON): {json.dumps(catalog, ensure_ascii=False)}"
                            ),
                        },
                        {
                            "type": "image_url",
                            "image_url": image_url_obj,
                        },
                    ],
                },
            ],
        }

        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                resp = client.post(
                    self.base_url,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            raise VisionProviderError(
                code="AI_PROVIDER_TIMEOUT",
                message="Vision AI analysis timed out. Your image is preserved—please retry or describe it manually.",
                status_code=504,
            ) from exc
        except httpx.HTTPError as exc:
            raise VisionProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Could not reach the Vision AI provider. Your image remains usable for manual submission.",
                status_code=503,
            ) from exc

        if resp.status_code == 429:
            raise VisionProviderError(
                code="AI_RATE_LIMITED",
                message="Vision AI rate limit reached. Please try again shortly or submit manually.",
                status_code=429,
            )
        if resp.status_code in {401, 403}:
            raise VisionProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Vision AI provider rejected authentication credentials.",
                status_code=502,
            )
        if resp.status_code >= 400:
            raise VisionProviderError(
                code="AI_PROVIDER_UNAVAILABLE",
                message="Vision AI provider returned an error while analyzing the image.",
                status_code=502,
            )

        try:
            body = resp.json()
            raw_content = body["choices"][0]["message"]["content"]
            parsed = VisionProviderSchema.model_validate_json(raw_content)
        except Exception as exc:
            raise VisionProviderError(
                code="VISION_INVALID_RESPONSE",
                message="Vision AI returned malformed analysis output. Please retry or fill the form manually.",
                status_code=502,
            ) from exc

        is_uncertain = (
            parsed.image_quality in {"unclear", "unreadable"}
            or parsed.visible_issue is None
            or parsed.suggested_department_code is None
        )

        return VisionAnalysisResult(
            provider=self.provider_name,
            model=self.model,
            analysis_status="uncertain" if is_uncertain else "completed",
            image_quality=parsed.image_quality,
            detected_objects=[str(obj).strip() for obj in parsed.detected_objects if str(obj).strip()],
            visible_issue=parsed.visible_issue.strip() if parsed.visible_issue else None,
            issue_description=parsed.issue_description.strip(),
            suggested_department_code=parsed.suggested_department_code,
            suggested_category_code=parsed.suggested_category_code,
            suggested_priority=parsed.suggested_priority,
            confidence=parsed.confidence,
            limitations=[str(item).strip() for item in parsed.limitations if str(item).strip()],
        )


def get_vision_provider(settings: Settings) -> VisionAnalysisProvider:
    provider = settings.vision_provider
    if provider == "none":
        raise VisionProviderError(
            code="AI_PROVIDER_UNCONFIGURED",
            message="Vision AI provider is not enabled yet. Set VISION_PROVIDER and VISION_API_KEY in environment configuration.",
            status_code=503,
        )

    base_url = settings.vision_base_url.strip() or VISION_CHAT_URLS.get(provider, "")
    if not base_url:
        raise VisionProviderError(
            code="AI_PROVIDER_UNCONFIGURED",
            message="VISION_BASE_URL is required for custom OpenAI-compatible vision endpoints.",
            status_code=503,
        )

    model = settings.vision_model.strip() or VISION_DEFAULT_MODELS.get(provider, "gpt-4o-mini")
    return OpenAICompatibleVisionProvider(
        provider_name=provider,
        api_key=settings.vision_api_key.strip(),
        model=model,
        base_url=base_url,
        timeout_seconds=settings.vision_timeout_seconds,
    )
