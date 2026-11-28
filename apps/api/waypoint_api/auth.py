"""Supabase JWT verification (AGENTS.md § 12.1–12.4). The user id is the token's `sub`, never a body or query value."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any

import jwt
from fastapi import Depends, Header

from .config import settings
from .db import Db
from .errors import ApiError

ALGORITHMS = ["ES256", "RS256"]


@dataclass(frozen=True)
class User:
    id: str
    email: str


@lru_cache
def jwks() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(settings().jwks_url, cache_keys=True, lifespan=3600)


def unauthorized() -> ApiError:
    return ApiError(401, "unauthorized", "Your session ended. Log in again.")


def verify(token: str) -> dict[str, Any]:
    """Signature from JWKS, aud = authenticated, exp, issuer = our Supabase URL; anything else is 401."""
    try:
        key = jwks().get_signing_key_from_jwt(token).key
        claims: dict[str, Any] = jwt.decode(
            token,
            key,
            algorithms=ALGORITHMS,
            audience="authenticated",
            issuer=settings().issuer,
            options={"require": ["exp", "sub", "aud", "iss"]},
        )
    except (jwt.PyJWTError, ValueError) as e:
        raise unauthorized() from e
    return claims


def authed_user(authorization: Annotated[str | None, Header()] = None) -> User:
    """Verified user without the consent gate: only GET/PUT/DELETE /me use this directly."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise unauthorized()
    claims = verify(authorization.split(" ", 1)[1].strip())
    return User(id=str(claims["sub"]), email=str(claims.get("email") or ""))


AuthedUser = Annotated[User, Depends(authed_user)]


def current_user(user: AuthedUser, db: Db) -> User:
    """Consent gate (§ 12.2): every user route except /me refuses until a consented profile exists."""
    row = db.execute("select consent_version from app.profiles where id = %s", (user.id,)).fetchone()
    if row is None or not row["consent_version"]:
        raise ApiError(403, "consent_required", "Finish setup and agree to the consent text first.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_admin(user: CurrentUser, db: Db) -> User:
    """Row in app.admins, checked on every /admin call. Non-admins get a plain 403 with no hint (§ 11)."""
    if db.execute("select 1 from app.admins where profile_id = %s", (user.id,)).fetchone() is None:
        raise ApiError(403, "forbidden", "Forbidden.")
    return user


Admin = Annotated[User, Depends(require_admin)]
