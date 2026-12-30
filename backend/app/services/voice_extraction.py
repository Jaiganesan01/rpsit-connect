from __future__ import annotations

import json
import re
from typing import Any

import httpx
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.master_data import Category, Department

FLOOR_RE = re.compile(
    r"\b(ground|first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\s+floor\b",
    re.IGNORECASE,
)
ROOM_RE = re.compile(
    r"\b(?:room|lab|hall|classroom|block)\s*(?:no\.?|number|#)?\s*([A-Za-z0-9-]{1,12})\b",
    re.IGNORECASE,
)

# Multilingual keyword signals mapped strictly to seeded/configured department codes
DEPT_KEYWORD_RULES: dict[str, tuple[str, ...]] = {
    "ELECTRICAL": (
        "fan",
        "fans",
        "மின்விசிறி",
        "ஃபேன்",
        "light",
        "lights",
        "tube light",
        "விளக்கு",
        "switch",
        "socket",
        "plug",
        "power",
        "current",
        "மின்சாரம்",
        "voltage",
        "short circuit",
        "spark",
        "ac ",
        "air conditioner",
    ),
    "IT_NETWORK": (
        "wifi",
        "wi-fi",
        "internet",
        "network",
        "lan",
        "router",
        "projector",
        "computer",
        "pc ",
        "system",
        "monitor",
        "keyboard",
        "mouse",
        "lab computer",
        "smart board",
        "audio",
        "mic",
        "speaker",
        "slow",
        "நெட்வொர்க்",
        "இன்டர்நெட்",
        "கணினி",
        "ப்ரொஜெக்டர்",
    ),
    "WATER_SANITATION": (
        "water",
        "drinking water",
        "water motor",
        "tap",
        "pipe",
        "leak",
        "leaking",
        "plumbing",
        "toilet",
        "restroom",
        "washroom",
        "bathroom",
        "drain",
        "flush",
        "தண்ணீர்",
        "குடிநீர்",
        "thanni",
        "கழிப்பறை",
        "குழாய்",
    ),
    "CLASSROOM_MAINT": (
        "desk",
        "bench",
        "chair",
        "table",
        "board",
        "blackboard",
        "whiteboard",
        "door",
        "lock",
        "window",
        "hinge",
        "podium",
        "பலகை",
        "நாற்காலி",
        "கதவு",
        "ஜன்னல்",
        "கிளாஸ்",
        "classroom",
    ),
    "HOUSEKEEPING": (
        "clean",
        "cleaning",
        "dirty",
        "sweep",
        "mop",
        "spill",
        "garbage",
        "trash",
        "dustbin",
        "waste",
        "smell",
        "odor",
        "சுத்தம்",
        "குப்பை",
    ),
    "CIVIL_INFRA": (
        "wall",
        "ceiling",
        "roof",
        "flooring",
        "tiles",
        "tile",
        "crack",
        "seepage",
        "damp",
        "paint",
        "staircase",
        "railing",
        "pavement",
        "drainage",
        "சுவர்",
        "கூரை",
    ),
}

EQUIPMENT_TERMS: tuple[tuple[str, str], ...] = (
    ("wi-fi", "Wi-Fi"),
    ("wifi", "Wi-Fi"),
    ("internet", "Internet connection"),
    ("network", "Network connection"),
    ("projector", "Projector"),
    ("computer", "Computer"),
    ("water motor", "Water motor"),
    ("fan", "Ceiling/Wall Fan"),
    ("ஃபேன்", "Fan"),
    ("மின்விசிறி", "Fan"),
    ("light", "Light fixture"),
    ("switch", "Electrical switch"),
    ("tap", "Water tap"),
    ("pipe", "Water pipe"),
    ("toilet", "Restroom fixture"),
    ("bench", "Bench"),
    ("desk", "Desk"),
    ("chair", "Chair"),
    ("door", "Door"),
    ("window", "Window"),
)

LLM_CHAT_URLS = {
    "groq": "https://api.groq.com/openai/v1/chat/completions",
    "openai": "https://api.openai.com/v1/chat/completions",
}


class LlmExtractionSchema(BaseModel):
    possible_title: str | None = Field(default=None, max_length=160)
    mentioned_issue: str | None = Field(default=None, max_length=200)
    floor_cue: str | None = Field(default=None, max_length=80)
    room_cue: str | None = Field(default=None, max_length=80)
    mentioned_equipment: str | None = Field(default=None, max_length=120)
    department_code: str | None = None
    category_code: str | None = None
    priority_recommendation: str | None = Field(default=None, pattern="^(low|medium|high|critical)$")
    missing_information: list[str] = Field(default_factory=list)


def _match_department_and_category(
    transcript: str,
    departments: list[Department],
    categories: list[Category],
) -> tuple[Department | None, Category | None]:
    lowered = f" {transcript.lower()} "
    best_code: str | None = None
    best_score = 0

    active_codes = {d.code: d for d in departments}
    for code, keywords in DEPT_KEYWORD_RULES.items():
        if code not in active_codes:
            continue
        score = sum(1 for kw in keywords if kw in lowered)
        if score > best_score:
            best_score = score
            best_code = code

    matched_dept = active_codes.get(best_code) if best_code else None
    matched_cat: Category | None = None

    if matched_dept is not None:
        dept_cats = [c for c in categories if c.department_id == matched_dept.id]
        # Score active categories inside matched department by name/code token overlap
        best_cat_score = 0
        for cat in dept_cats:
            tokens = [t for t in re.split(r"[\s/_-]+", f"{cat.name} {cat.code}".lower()) if len(t) >= 3]
            c_score = sum(1 for tok in tokens if tok in lowered)
            if c_score > best_cat_score:
                best_cat_score = c_score
                matched_cat = cat
        if matched_cat is None and len(dept_cats) == 1:
            matched_cat = dept_cats[0]

    return matched_dept, matched_cat


def _deterministic_extract(
    transcript: str,
    departments: list[Department],
    categories: list[Category],
) -> dict[str, Any]:
    lowered = transcript.lower()
    floor_match = FLOOR_RE.search(transcript)
    room_match = ROOM_RE.search(transcript)

    floor_val = floor_match.group(0) if floor_match else None
    room_val = room_match.group(0) if room_match else None

    equipment = None
    for needle, label in EQUIPMENT_TERMS:
        if needle in lowered:
            equipment = label
            break

    matched_dept, matched_cat = _match_department_and_category(transcript, departments, categories)

    # Build a concise neutral issue title only when supported by transcript text
    if equipment and any(neg in lowered for neg in ("not working", "வேலை செய்யல", "aagala", "broken", "slow", "leak")):
        issue_label = f"{equipment} issue reported"
    elif equipment:
        issue_label = f"{equipment} maintenance needed"
    else:
        issue_label = None

    possible_title = issue_label
    if possible_title and floor_val:
        possible_title = f"{possible_title} ({floor_val})"

    missing: list[str] = []
    if not room_val:
        missing.append("Exact room or facility identification")
    if matched_dept is None:
        missing.append("Service department confirmation")
    if matched_cat is None:
        missing.append("Specific complaint subcategory")

    # Never invent urgency/priority when not explicitly justified
    return {
        "description": transcript.strip(),
        "possible_title": possible_title,
        "mentioned_issue": issue_label,
        "mentioned_location": {
            "floor": floor_val,
            "room": room_val,
        },
        "mentioned_equipment": equipment,
        "suggested_department_id": matched_dept.id if matched_dept else None,
        "suggested_department_name": matched_dept.name if matched_dept else None,
        "suggested_category_id": matched_cat.id if matched_cat else None,
        "suggested_category_name": matched_cat.name if matched_cat else None,
        "priority_recommendation": None,
        "missing_information": missing,
        "extraction_method": "deterministic_catalog_match",
    }


def _try_llm_extract(
    settings: Settings,
    transcript: str,
    departments: list[Department],
    categories: list[Category],
) -> dict[str, Any] | None:
    if settings.llm_provider == "none" or not settings.llm_api_key.strip():
        return None
    base_url = settings.llm_base_url.strip() or LLM_CHAT_URLS.get(settings.llm_provider, "")
    if not base_url:
        return None

    dept_by_code = {d.code: d for d in departments}
    cat_by_code = {c.code: c for c in categories}
    catalog_summary = [
        {
            "department_code": d.code,
            "department_name": d.name,
            "categories": [
                {"code": c.code, "name": c.name}
                for c in categories
                if c.department_id == d.id
            ],
        }
        for d in departments
    ]

    system_prompt = (
        "You extract structured campus maintenance fields strictly from a spoken transcript (Tamil, English, Tanglish, or mixed). "
        "NEVER invent building names, room numbers, or priority if not clearly stated. "
        "NEVER rewrite technical terms (keep Wi-Fi, Internet, Fan, Network, Projector, Computer, Water motor). "
        "Select department_code and category_code ONLY from the provided catalog, or return null. "
        "Return strict JSON with keys: possible_title, mentioned_issue, floor_cue, room_cue, "
        "mentioned_equipment, department_code, category_code, priority_recommendation, missing_information."
    )
    user_payload = json.dumps(
        {"catalog": catalog_summary, "transcript": transcript},
        ensure_ascii=False,
    )

    try:
        with httpx.Client(timeout=settings.llm_timeout_seconds) as client:
            resp = client.post(
                base_url,
                headers={"Authorization": f"Bearer {settings.llm_api_key.strip()}"},
                json={
                    "model": settings.llm_model,
                    "temperature": 0.0,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_payload},
                    ],
                },
            )
        if resp.status_code >= 400:
            return None
        content = resp.json()["choices"][0]["message"]["content"]
        parsed = LlmExtractionSchema.model_validate_json(content)
    except Exception:
        return None

    matched_dept = dept_by_code.get(parsed.department_code) if parsed.department_code else None
    matched_cat = cat_by_code.get(parsed.category_code) if parsed.category_code else None
    if matched_cat is not None and matched_dept is not None and matched_cat.department_id != matched_dept.id:
        matched_cat = None

    return {
        "description": transcript.strip(),
        "possible_title": parsed.possible_title,
        "mentioned_issue": parsed.mentioned_issue,
        "mentioned_location": {
            "floor": parsed.floor_cue,
            "room": parsed.room_cue,
        },
        "mentioned_equipment": parsed.mentioned_equipment,
        "suggested_department_id": matched_dept.id if matched_dept else None,
        "suggested_department_name": matched_dept.name if matched_dept else None,
        "suggested_category_id": matched_cat.id if matched_cat else None,
        "suggested_category_name": matched_cat.name if matched_cat else None,
        "priority_recommendation": parsed.priority_recommendation,
        "missing_information": parsed.missing_information,
        "extraction_method": "llm_assisted",
    }


def extract_complaint_fields(
    db: Session,
    settings: Settings,
    *,
    transcript: str,
) -> dict[str, Any]:
    """
    Extracts structured complaint cues validated strictly against active DB departments & categories.
    Never invents campus buildings/rooms or submits tickets automatically.
    """
    departments = db.scalars(
        select(Department).where(Department.is_active.is_(True)).order_by(Department.display_order)
    ).all()
    categories = db.scalars(
        select(Category).where(Category.is_active.is_(True)).order_by(Category.display_order)
    ).all()

    llm_result = _try_llm_extract(settings, transcript, list(departments), list(categories))
    if llm_result is not None:
        return llm_result
    return _deterministic_extract(transcript, list(departments), list(categories))
