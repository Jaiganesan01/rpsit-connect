from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.core.logging import redact_dict
from app.models.comms import AuditLog


def record_audit_log(
    db: Session,
    *,
    action: str,
    entity_type: str,
    summary: str,
    actor_id: str | None = None,
    actor_name: str | None = None,
    actor_role: str | None = None,
    entity_id: str | None = None,
    result: str = "succeeded",
    metadata: dict[str, Any] | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    request_id: str | None = None,
    commit: bool = False,
) -> AuditLog:
    entry = AuditLog(
        actor_id=actor_id,
        actor_name=actor_name,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary,
        result=result,
        metadata_json=redact_dict(metadata),
        ip_address=ip_address,
        user_agent=user_agent[:512] if user_agent else None,
        request_id=request_id,
    )
    db.add(entry)
    if commit:
        db.commit()
    return entry
