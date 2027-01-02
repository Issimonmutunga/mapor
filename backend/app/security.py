"""Sessions, request guards, rate limiting and spreadsheet-safe text."""

from __future__ import annotations

import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException, Request, status
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from .config import settings
from .storage import get_storage

SESSION_COOKIE = "mapor_session"
_serializer = URLSafeTimedSerializer(settings.secret_key, salt="mapor-session")


def make_session(user_id: str) -> str:
    return _serializer.dumps({"uid": user_id})


def read_session(token: str) -> str | None:
    try:
        return _serializer.loads(token, max_age=settings.session_max_age)["uid"]
    except (BadSignature, SignatureExpired, KeyError, TypeError):
        return None


def current_user(request: Request) -> dict:
    """The only source of identity: the signed session cookie, never a client-sent ID."""
    token = request.cookies.get(SESSION_COOKIE)
    user_id = read_session(token) if token else None
    user = get_storage().get_user(user_id) if user_id else None
    if not user or user["status"] != "active":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")
    return user


CurrentUser = Depends(current_user)


def owned_project(project_id: str, user: dict) -> dict:
    """404 (not 403) for missing or foreign projects so IDs cannot be probed."""
    project = get_storage().get_project(project_id)
    if not project or project["user_id"] != user["user_id"] or project["status"] != "active":
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    return project


def owned_class(class_id: str, user: dict) -> dict:
    cls = get_storage().get_class(class_id)
    if not cls:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Class not found")
    owned_project(cls["project_id"], user)
    return cls


FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def csv_safe(value: str) -> str:
    """Neutralise spreadsheet formula injection in exported text."""
    return "'" + value if value.startswith(FORMULA_PREFIXES) else value


class GuardMiddleware(BaseHTTPMiddleware):
    """Body size limit, CSRF header on mutations, per-IP rate limiting."""

    def __init__(self, app):
        super().__init__(app)
        self.hits: dict[tuple[str, str], deque] = defaultdict(deque)

    def _limited(self, key: tuple[str, str], limit: int) -> bool:
        now = time.monotonic()
        q = self.hits[key]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= limit:
            return True
        q.append(now)
        return False

    async def dispatch(self, request: Request, call_next):
        ip = request.client.host if request.client else "unknown"
        if settings.trust_proxy:
            # First hop is the visitor; Vercel overwrites this header, so it can't be spoofed through it.
            forwarded = request.headers.get("x-forwarded-for", "")
            ip = forwarded.split(",")[0].strip() or ip
        is_auth = request.url.path.startswith("/api/auth/")
        limit = settings.auth_rate_limit_per_minute if is_auth and request.method == "POST" else settings.rate_limit_per_minute
        if self._limited((ip, "auth" if is_auth else "api"), limit):
            return JSONResponse({"detail": "Too many requests"}, status_code=429)

        length = request.headers.get("content-length")
        if length and int(length) > settings.max_body_bytes:
            return JSONResponse({"detail": "Request too large"}, status_code=413)

        # Paystack's webhook can't send X-Mapor; it is authenticated by its HMAC signature instead.
        signed_webhook = request.url.path == "/api/credits/paystack/webhook"
        if request.method in ("POST", "PATCH", "PUT", "DELETE") and not signed_webhook and request.headers.get("x-mapor") != "1":
            return JSONResponse({"detail": "Missing X-Mapor header"}, status_code=403)

        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        return response
