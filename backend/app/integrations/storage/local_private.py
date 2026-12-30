from __future__ import annotations

import hashlib
import hmac
import time
import uuid
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings


class PrivateStorageProvider(Protocol):
    def put_bytes(self, content: bytes, extension: str) -> tuple[str, str]: ...
    def read_bytes(self, storage_key: str) -> bytes: ...
    def create_signed_download_path(self, storage_key: str, attachment_id: str) -> tuple[str, int]: ...


class LocalPrivateStorage:
    """
    Stores private attachments outside any public static folder.
    Downloads require an HMAC-signed short-lived token bound to storage_key and expiry.
    Swap to S3/MinIO adapter via STORAGE_PROVIDER without changing domain code.
    """

    def __init__(self, root_dir: str | None = None) -> None:
        settings = get_settings()
        self.root = Path(root_dir or settings.storage_local_root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.ttl_seconds = settings.storage_signed_url_ttl_seconds
        self.secret = settings.storage_signing_secret.encode("utf-8")

    def _safe_resolve(self, storage_key: str) -> Path:
        target = (self.root / storage_key).resolve()
        if not str(target).startswith(str(self.root)):
            raise ValueError("Invalid storage key path.")
        return target

    def put_bytes(self, content: bytes, extension: str) -> tuple[str, str]:
        safe_ext = "".join(ch for ch in extension.lower() if ch.isalnum())[:8] or "bin"
        key = f"{uuid.uuid4().hex}.{safe_ext}"
        target = self._safe_resolve(key)
        target.write_bytes(content)
        checksum = hashlib.sha256(content).hexdigest()
        return key, checksum

    def read_bytes(self, storage_key: str) -> bytes:
        target = self._safe_resolve(storage_key)
        return target.read_bytes()

    def delete_bytes(self, storage_key: str) -> bool:
        target = self._safe_resolve(storage_key)
        if target.exists():
            target.unlink()
            return True
        return False

    def create_signed_download_path(self, storage_key: str, attachment_id: str) -> tuple[str, int]:
        expires = int(time.time()) + self.ttl_seconds
        payload = f"{attachment_id}:{storage_key}:{expires}".encode("utf-8")
        signature = hmac.new(self.secret, payload, hashlib.sha256).hexdigest()
        path = f"/api/v1/files/download?attachment_id={attachment_id}&expires={expires}&sig={signature}"
        return path, self.ttl_seconds

    def verify_signature(self, storage_key: str, attachment_id: str, expires: int, sig: str) -> bool:
        if expires < int(time.time()):
            return False
        payload = f"{attachment_id}:{storage_key}:{expires}".encode("utf-8")
        expected = hmac.new(self.secret, payload, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, sig)


_storage_singleton: LocalPrivateStorage | None = None


def get_storage() -> LocalPrivateStorage:
    global _storage_singleton
    if _storage_singleton is None:
        _storage_singleton = LocalPrivateStorage()
    return _storage_singleton


def reset_storage() -> None:
    global _storage_singleton
    _storage_singleton = None
