"""Every error leaves as {"error": {"code", "message", "details"}} with a code from AGENTS.md § 10. Logs hold ids and codes only."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("waypoint.api")

STATUS_CODE = {
    400: "validation_failed",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "not_found",
    409: "conflict",
    410: "gone",
    422: "validation_failed",
    429: "rate_limited",
}


class ApiError(Exception):
    def __init__(
        self, status: int, code: str, message: str, details: list[Any] | None = None, headers: dict[str, str] | None = None
    ) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.details, self.headers = status, code, message, details or [], headers


def body(code: str, message: str, details: list[Any] | None = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details or []}}


def not_found(message: str = "Not found.") -> ApiError:
    return ApiError(404, "not_found", message)


def field_error(field: str, message: str) -> ApiError:
    return ApiError(422, "validation_failed", message, [{"field": field, "message": message}])


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    def api_error(_: Request, e: ApiError) -> JSONResponse:
        return JSONResponse(body(e.code, e.message, e.details), status_code=e.status, headers=e.headers)

    @app.exception_handler(RequestValidationError)
    def validation(_: Request, e: RequestValidationError) -> JSONResponse:
        details = [
            {"field": ".".join(str(p) for p in err["loc"] if p not in ("body", "query", "path")), "message": err["msg"]}
            for err in e.errors()
        ]
        return JSONResponse(body("validation_failed", "Some fields need fixing.", details), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    def http_error(_: Request, e: StarletteHTTPException) -> JSONResponse:
        code = STATUS_CODE.get(e.status_code, "internal")
        message = "Not found." if e.status_code in (404, 405) else str(e.detail)
        return JSONResponse(body(code, message), status_code=404 if e.status_code == 405 else e.status_code)

    @app.exception_handler(Exception)
    def unexpected(request: Request, e: Exception) -> JSONResponse:
        log.error("internal error on %s %s: %s", request.method, request.url.path, type(e).__name__)
        return JSONResponse(body("internal", "Something went wrong. Try again."), status_code=500)
