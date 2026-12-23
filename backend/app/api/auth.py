from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rate_limit import (
    check_and_record_register_rate_limit,
    check_login_rate_limit,
    clear_login_failures,
    get_client_ip,
    record_login_failure,
)
from app.core.security import create_access_token, get_current_user, hash_password, verify_password
from app.models.admin import User
from app.schemas.auth import AuthUserResponse, LoginRequest, RegisterRequest, TokenResponse

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate an active user or administrator and issue a signed JWT access token."""
    normalized_email = payload.email.strip().lower()
    client_ip = get_client_ip(request)
    check_login_rate_limit(client_ip, normalized_email)

    user = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        record_login_failure(client_ip, normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        record_login_failure(client_ip, normalized_email)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated.",
        )

    clear_login_failures(client_ip, normalized_email)
    token, expires_in = create_access_token(user)
    return TokenResponse(
        access_token=token,
        expires_in_seconds=expires_in,
        user=AuthUserResponse.model_validate(user),
    )


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    """Register an ordinary user account (always role='user') and return a signed JWT token."""
    client_ip = get_client_ip(request)
    check_and_record_register_rate_limit(client_ip)

    normalized_email = payload.email.strip().lower()
    existing = db.execute(select(User.id).where(User.email == normalized_email)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        name=payload.name,
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role="user",
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from exc
    db.refresh(user)

    token, expires_in = create_access_token(user)
    return TokenResponse(
        access_token=token,
        expires_in_seconds=expires_in,
        user=AuthUserResponse.model_validate(user),
    )


@router.get("/me", response_model=AuthUserResponse)
def read_current_user(current_user: User = Depends(get_current_user)) -> AuthUserResponse:
    """Return profile and role of the currently authenticated user."""
    return AuthUserResponse.model_validate(current_user)
