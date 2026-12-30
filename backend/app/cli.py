from __future__ import annotations

import getpass
import os
import sys

from sqlalchemy import select

from app.core.security import hash_password, validate_password_policy
from app.db.seed import seed_baseline
from app.db.session import get_session_factory
from app.models.auth import Role, User, UserRole


def cmd_seed() -> None:
    session = get_session_factory()()
    try:
        seed_baseline(session)
        print("Baseline seed complete (7 roles, permissions, 6 initial departments, safe settings).")

        # Optional non-interactive bootstrap for PaaS free tiers (only if no Principal exists yet)
        p_email = os.getenv("BOOTSTRAP_PRINCIPAL_EMAIL", "").strip().lower()
        p_name = os.getenv("BOOTSTRAP_PRINCIPAL_NAME", "").strip()
        p_id = os.getenv("BOOTSTRAP_PRINCIPAL_ID", "").strip()
        p_pwd = os.getenv("BOOTSTRAP_PRINCIPAL_PASSWORD", "")
        if p_email and p_name and p_id and p_pwd:
            principal_role = session.scalar(select(Role).where(Role.key == "principal"))
            existing_principal = (
                session.scalar(
                    select(UserRole).where(UserRole.role_id == principal_role.id)
                )
                if principal_role is not None
                else None
            )
            if principal_role is not None and existing_principal is None:
                if session.scalar(select(User).where(User.email == p_email)) is None:
                    issues = validate_password_policy(p_pwd, 8)
                    if not issues:
                        user = User(
                            email=p_email,
                            institutional_id=p_id,
                            full_name=p_name,
                            password_hash=hash_password(p_pwd),
                            account_type="admin",
                            is_active=True,
                            is_email_verified=True,
                            must_change_password=False,
                        )
                        session.add(user)
                        session.flush()
                        session.add(UserRole(user_id=user.id, role_id=principal_role.id))
                        session.commit()
                        print("Initial Principal – Super Admin account bootstrapped.")
    finally:
        session.close()


def cmd_create_principal() -> None:
    """Secure interactive bootstrap for the initial Principal – Super Admin account (never hardcoded)."""
    email = input("Principal official email: ").strip().lower()
    full_name = input("Full name: ").strip()
    inst_id = input("Institutional ID: ").strip()
    password = getpass.getpass("Initial strong password (12+ chars): ")

    issues = validate_password_policy(password)
    if issues:
        print("Password rejected:")
        for issue in issues:
            print(f" - {issue}")
        sys.exit(1)

    session = get_session_factory()()
    try:
        seed_baseline(session)
        if session.scalar(select(User).where(User.email == email)) is not None:
            print("A user with this email already exists.")
            sys.exit(1)
        principal_role = session.scalar(select(Role).where(Role.key == "principal"))
        assert principal_role is not None
        user = User(
            email=email,
            institutional_id=inst_id,
            full_name=full_name,
            password_hash=hash_password(password),
            account_type="admin",
            is_active=True,
            is_email_verified=True,
            must_change_password=True,
        )
        session.add(user)
        session.flush()
        session.add(UserRole(user_id=user.id, role_id=principal_role.id))
        session.commit()
        print("Initial Principal – Super Admin account created securely.")
    finally:
        session.close()


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    if action == "seed":
        cmd_seed()
    elif action == "create-principal":
        cmd_create_principal()
    else:
        print("Usage: python -m app.cli [seed | create-principal]")
        sys.exit(1)
