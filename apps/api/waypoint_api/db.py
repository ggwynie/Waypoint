"""Connection pool. SQL is always parameterized (%s placeholders); never built with f-strings (AGENTS.md § 12.7)."""

from __future__ import annotations

from collections.abc import Iterator
from functools import lru_cache
from typing import Annotated, Any

import psycopg
from fastapi import Depends
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings


@lru_cache
def pool() -> ConnectionPool[psycopg.Connection[dict[str, Any]]]:
    # prepare_threshold=None: the Supabase transaction pooler (port 6543) cannot keep named prepared statements.
    return ConnectionPool(
        settings().database_url,
        min_size=1,
        max_size=8,
        kwargs={"row_factory": dict_row, "prepare_threshold": None, "connect_timeout": 10},
        open=True,
    )


def get_db() -> Iterator[psycopg.Connection[dict[str, Any]]]:
    """One transaction per request: committed on success, rolled back on any error."""
    with pool().connection() as conn, conn.transaction():
        yield conn


Db = Annotated[psycopg.Connection[dict[str, Any]], Depends(get_db)]
