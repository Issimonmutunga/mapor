from fastapi import APIRouter, HTTPException, Response

from ..config import settings
from ..models import DevLogin, GoogleLogin
from ..security import SESSION_COOKIE, CurrentUser, make_session
from ..storage import get_storage

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _public(user: dict) -> dict:
    return {k: user[k] for k in ("user_id", "email", "display_name")}


def _start_session(response: Response, user: dict) -> dict:
    response.set_cookie(
        SESSION_COOKIE, make_session(user["user_id"]), max_age=settings.session_max_age,
        httponly=True, secure=not settings.is_dev, samesite="lax", path="/",
    )
    return _public(user)


@router.get("/config")
def auth_config():
    return {"google_client_id": settings.google_client_id, "dev_login": settings.is_dev}


@router.post("/google")
def google_login(body: GoogleLogin, response: Response):
    """Sign in (and register on first use) with a Google ID token verified server-side."""
    if not settings.google_client_id:
        raise HTTPException(400, "Google sign-in is not configured")
    from google.auth.transport import requests as g_requests
    from google.oauth2 import id_token

    try:
        info = id_token.verify_oauth2_token(body.credential, g_requests.Request(), settings.google_client_id)
    except ValueError:
        raise HTTPException(401, "Invalid Google credential")
    if not info.get("email_verified"):
        raise HTTPException(401, "Google email is not verified")
    user = get_storage().upsert_user(info["email"], info.get("name") or info["email"].split("@")[0])
    return _start_session(response, user)


@router.post("/dev-login")
def dev_login(body: DevLogin, response: Response):
    if not settings.is_dev:
        raise HTTPException(404)
    user = get_storage().upsert_user(body.email, body.email.split("@")[0])
    return _start_session(response, user)


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(user: dict = CurrentUser):
    return _public(user)
