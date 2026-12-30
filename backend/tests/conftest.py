from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.rate_limit import rate_limiter
from app.core.security import CSRF_COOKIE_NAME, hash_password
from app.db.seed import seed_baseline
from app.db.session import get_session_factory, reset_engine
from app.integrations.storage.local_private import reset_storage
from app.main import create_app
from app.models.auth import Role, User, UserRole
from app.models.master_data import Category, Department, DepartmentMembership, Location

BACKEND_DIR = Path(__file__).resolve().parents[1]
STRONG_TEST_PASSWORD = "TestUser!2026#Secure"


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Path]:
    db_file = tmp_path / "test_rpsit.db"
    storage_dir = tmp_path / "private_storage"
    storage_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("JWT_SECRET_KEY", "test-jwt-secret-key-at-least-32-characters-long")
    monkeypatch.setenv("STORAGE_SIGNING_SECRET", "test-storage-signing-secret-32-chars")
    monkeypatch.setenv("STORAGE_LOCAL_ROOT", str(storage_dir))
    monkeypatch.setenv("COOKIE_SECURE", "false")
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    monkeypatch.setenv("EMAIL_ENABLED", "false")

    get_settings.cache_clear()
    reset_engine()
    reset_storage()
    rate_limiter.reset()

    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_file.as_posix()}")
    command.upgrade(alembic_cfg, "head")

    session = get_session_factory()()
    try:
        seed_baseline(session)
    finally:
        session.close()

    yield {"db_file": db_file, "storage_dir": storage_dir, "alembic_ini": BACKEND_DIR / "alembic.ini"}

    reset_engine()
    reset_storage()
    get_settings.cache_clear()
    rate_limiter.reset()


@pytest.fixture()
def db(isolated_env: dict[str, Path]) -> Generator[Session, None, None]:
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(isolated_env: dict[str, Path]) -> Generator[TestClient, None, None]:
    app = create_app()
    with TestClient(app) as tc:
        yield tc


def make_client(isolated_env: dict[str, Path]) -> TestClient:
    """Creates an independent TestClient sharing the same isolated test DB & storage."""
    return TestClient(create_app())


def create_user(
    db: Session,
    *,
    email: str,
    role_key: str,
    full_name: str,
    institutional_id: str,
    department_code: str | None = None,
    password: str = STRONG_TEST_PASSWORD,
    must_change_password: bool = False,
    is_active: bool = True,
    academic_year: str | None = None,
    designation: str | None = None,
) -> User:
    role = db.scalar(select(Role).where(Role.key == role_key))
    assert role is not None, f"Seeded role '{role_key}' missing"

    dept_id = None
    if department_code:
        dept = db.scalar(select(Department).where(Department.code == department_code))
        assert dept is not None, f"Seeded dept '{department_code}' missing"
        dept_id = dept.id

    acct_type = "student" if role_key == "student" else ("admin" if role_key in {"principal", "system_admin"} else "staff")
    user = User(
        email=email.lower(),
        institutional_id=institutional_id,
        full_name=full_name,
        password_hash=hash_password(password),
        account_type=acct_type,
        department_id=dept_id,
        academic_year=academic_year,
        designation=designation,
        is_active=is_active,
        is_email_verified=is_active,
        must_change_password=must_change_password,
    )
    db.add(user)
    db.flush()
    db.add(UserRole(user_id=user.id, role_id=role.id, department_id=dept_id))
    if dept_id and role_key in {"hod", "facility_manager", "technician"}:
        db.add(DepartmentMembership(department_id=dept_id, user_id=user.id, membership_role=role_key))
    db.commit()
    db.refresh(user)
    return user


def seed_category_and_location(
    db: Session,
    *,
    department_code: str = "IT_NETWORK",
    category_code: str = "WIFI_OUTAGE",
    category_name: str = "Wi-Fi / LAN Connectivity",
    location_code: str = "TEST-LOC-01",
    location_name: str = "Test Academic Block 1 / Floor 1 / Room 101",
) -> tuple[Department, Category, Location]:
    dept = db.scalar(select(Department).where(Department.code == department_code))
    assert dept is not None
    cat = db.scalar(select(Category).where(Category.code == category_code))
    if cat is None:
        cat = Category(
            department_id=dept.id,
            code=category_code,
            name=category_name,
            default_priority="high",
        )
        db.add(cat)
    loc = db.scalar(select(Location).where(Location.code == location_code))
    if loc is None:
        loc = Location(
            code=location_code,
            name=location_name,
            location_type="room",
            full_path=location_name,
        )
        db.add(loc)
    db.commit()
    db.refresh(cat)
    db.refresh(loc)
    return dept, cat, loc


def login_client(
    tc: TestClient,
    identifier: str,
    password: str = STRONG_TEST_PASSWORD,
    portal_hint: str | None = None,
) -> tuple[dict, str]:
    payload: dict[str, object] = {"identifier": identifier, "password": password}
    if portal_hint:
        payload["portal_hint"] = portal_hint
    resp = tc.post("/api/v1/auth/login", json=payload)
    assert resp.status_code == 200, resp.text
    csrf = tc.cookies.get(CSRF_COOKIE_NAME) or ""
    assert csrf, "Missing CSRF cookie after login"
    return resp.json(), csrf


def csrf_headers(csrf_token: str) -> dict[str, str]:
    return {"X-CSRF-Token": csrf_token}
