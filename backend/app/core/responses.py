from __future__ import annotations

import math
from typing import Any


def ok(data: Any, request_id: str) -> dict[str, Any]:
    return {"data": data, "meta": {"request_id": request_id}}


def paginated(
    items: list[Any],
    *,
    page: int,
    page_size: int,
    total_items: int,
    request_id: str,
) -> dict[str, Any]:
    total_pages = max(1, math.ceil(total_items / page_size)) if page_size > 0 else 1
    return {
        "data": items,
        "pagination": {
            "page": page,
            "page_size": page_size,
            "total_items": total_items,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1,
        },
        "meta": {"request_id": request_id},
    }
