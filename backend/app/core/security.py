from __future__ import annotations

import hashlib
import hmac
import io
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, VerificationError
from PIL import Image, UnidentifiedImageError

from app.core.config import get_settings

# OWASP-aligned Argon2id parameters
_hasher = PasswordHasher(
    time_cost=3,
    memory_cost=65536,  # 64 MiB
    parallelism=2,
    hash_len=32,
    salt_len=16,
)

ACCESS_COOKIE_NAME = "rpsit_access_token"
REFRESH_COOKIE_NAME = "rpsit_refresh_token"
CSRF_COOKIE_NAME = "rpsit_csrf_token"

# Magic-byte signatures for strict upload inspection (never trust browser MIME alone)
ALLOWED_IMAGE_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/webp": (b"RIFF",),
}

ALLOWED_AUDIO_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    "audio/webm": (b"\x1a\x45\xdf\xa3",),
    "audio/ogg": (b"OggS",),
    "audio/wav": (b"RIFF",),
    "audio/mpeg": (b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2"),
    "audio/mp4": (b"\x00\x00\x00",),
}


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, Exception):
        return False


def validate_password_policy(password: str, min_length: int = 12) -> list[str]:
    issues: list[str] = []
    if len(password) < min_length:
        issues.append(f"Password must be at least {min_length} characters long.")
    if not re.search(r"[A-Z]", password):
        issues.append("Password must include at least one uppercase letter.")
    if not re.search(r"[a-z]", password):
        issues.append("Password must include at least one lowercase letter.")
    if not re.search(r"\d", password):
        issues.append("Password must include at least one digit.")
    if not re.search(r"[^A-Za-z0-9]", password):
        issues.append("Password must include at least one special symbol.")
    return issues


def generate_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token_sha256(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_access_token(user_id: str, session_id: str, role: str) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": user_id,
        "sid": session_id,
        "role": role,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.access_token_expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict[str, Any] | None:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
            options={"require": ["sub", "sid", "exp", "type"]},
        )
        if payload.get("type") != "access":
            return None
        return payload
    except jwt.PyJWTError:
        return None


def verify_csrf_token(cookie_token: str | None, header_token: str | None) -> bool:
    if not cookie_token or not header_token:
        return False
    return hmac.compare_digest(cookie_token, header_token)


def sniff_and_validate_upload(content: bytes, declared_mime: str | None, purpose: str) -> tuple[bool, str | None]:
    """Validates file content using magic bytes, rejecting SVG/HTML/executables."""
    if not content:
        return False, "Uploaded file is empty."

    base_mime = (declared_mime or "").split(";")[0].strip().lower()
    if purpose in {"issue_image", "resolution_evidence", "comment_attachment"}:
        sigs = ALLOWED_IMAGE_SIGNATURES.get(base_mime)
        if not sigs:
            return False, "Only JPEG, PNG, or WebP images are permitted."
        if not any(content.startswith(sig) for sig in sigs):
            return False, "File signature does not match an allowed image format."
        if base_mime == "image/webp" and content[8:12] != b"WEBP":
            return False, "Invalid WebP image header."
        return True, base_mime

    if purpose == "voice_audio":
        sigs = ALLOWED_AUDIO_SIGNATURES.get(base_mime)
        if not sigs:
            return False, "Unsupported audio format."
        if base_mime == "audio/wav" and content[8:12] != b"WAVE":
            return False, "Invalid WAV audio header."
        if base_mime == "audio/mp4" and b"ftyp" not in content[:16]:
            return False, "Invalid MP4 audio header."
        if base_mime not in {"audio/mp4"} and not any(content.startswith(sig) for sig in sigs):
            return False, "File signature does not match declared audio format."
        return True, base_mime

    return False, "Unsupported upload purpose."


def inspect_and_validate_image(
    content: bytes,
    declared_mime: str | None,
    *,
    max_dimension: int = 8192,
) -> tuple[bool, dict[str, Any]]:
    """
    Validates magic bytes, Pillow container integrity (catches truncated/corrupted files & decompression bombs),
    actual format (JPEG/PNG/WEBP), and dimensions.
    """
    is_valid, detected_mime_or_err = sniff_and_validate_upload(content, declared_mime, "issue_image")
    if not is_valid:
        return False, {"error": detected_mime_or_err or "Unsupported image file."}

    prev_max = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = max(1, max_dimension * max_dimension)
    try:
        with Image.open(io.BytesIO(content)) as img:
            img.verify()
        with Image.open(io.BytesIO(content)) as img2:
            fmt = (img2.format or "").upper()
            width, height = img2.size
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
        return False, {"error": "Uploaded image is corrupted or unreadable. Please retake or select another photo."}
    finally:
        Image.MAX_IMAGE_PIXELS = prev_max

    fmt_to_mime = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}
    real_mime = fmt_to_mime.get(fmt)
    if real_mime is None:
        return False, {"error": "Only JPEG, PNG, or WebP images are permitted."}
    if width <= 0 or height <= 0:
        return False, {"error": "Image dimensions are invalid."}
    if width > max_dimension or height > max_dimension:
        return False, {"error": f"Image dimensions exceed maximum supported {max_dimension}px limit."}

    return True, {"mime_type": real_mime, "width": width, "height": height, "format": fmt}


def sanitize_filename(filename: str | None) -> str:
    if not filename:
        return "attachment"
    base = filename.replace("\\", "/").split("/")[-1]
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._")
    return cleaned[:180] or "attachment"


def escape_csv_cell(value: Any) -> str:
    raw = "" if value is None else str(value)
    if raw and raw[0] in ("=", "+", "-", "@", "\t", "\r"):
        raw = f"'{raw}"
    return raw
