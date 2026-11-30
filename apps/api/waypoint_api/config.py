"""Settings from the environment. Secrets come only from env (Render store or a local .env), never from code."""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path


def _load_dotenv() -> None:
    env_file = Path(__file__).resolve().parents[3] / ".env"
    if env_file.exists():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


@dataclass(frozen=True)
class Settings:
    database_url: str
    supabase_url: str
    jwks_url: str
    service_role_key: str
    web_origin: str
    reminder_hmac_key: str
    demo_account_email: str = ""

    @property
    def issuer(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"


@lru_cache
def settings() -> Settings:
    _load_dotenv()
    supabase_url = os.environ.get("SUPABASE_URL", "")
    return Settings(
        database_url=os.environ.get("DATABASE_URL", ""),
        supabase_url=supabase_url,
        jwks_url=os.environ.get("SUPABASE_JWKS_URL") or f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json",
        service_role_key=os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""),
        web_origin=os.environ.get("WEB_ORIGIN", "http://localhost:3100"),
        reminder_hmac_key=os.environ.get("REMINDER_LINK_HMAC_KEY", ""),
        demo_account_email=os.environ.get("DEMO_ACCOUNT_EMAIL", ""),
    )
