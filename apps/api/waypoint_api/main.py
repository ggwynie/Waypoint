"""Waypoint API v1. Run locally: uv run fastapi dev apps/api/waypoint_api/main.py"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from . import errors
from .config import settings
from .routes import admin, feed, feedback, me, pilot, public, saved, submissions

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = FastAPI(title="Waypoint API", version="1.0.0", docs_url="/docs", redoc_url=None, max_body_size=64 * 1024)
errors.install(app)

# /ref/districts lists every kecamatan in Indonesia (~700 KB of JSON); gzip brings it near 100 KB.
app.add_middleware(GZipMiddleware, minimum_size=2048)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings().web_origin.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)


@app.middleware("http")
async def security_headers(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    if not request.url.path.startswith("/docs") and request.url.path != "/openapi.json":
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    return response


v1 = APIRouter(prefix="/v1")
for module in (public, me, feed, saved, feedback, pilot, submissions, admin):
    v1.include_router(module.router)
app.include_router(v1)
