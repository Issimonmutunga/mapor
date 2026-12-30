from fastapi import APIRouter, HTTPException, Response

from ..config import settings
from ..models import DevLogin, GoogleCode, GoogleLogin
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
    return {
        "google_client_id": settings.google_client_id,
        # True when the server can redeem auth codes, so the page may draw its own Google button.
        "google_custom": bool(settings.google_client_id and settings.google_client_secret),
        "dev_login": settings.is_dev,
    }


@router.post("/google")
def google_login(body: GoogleLogin, response: Response):
    """Sign in (and register on first use) with a Google ID token verified server-side."""
    if not settings.google_client_id:
        raise HTTPException(400, "Google sign-in is not configured")
    return _session_from_id_token(body.credential, response)


def _session_from_id_token(credential: str, response: Response) -> dict:
    from google.auth.transport import requests as g_requests
    from google.oauth2 import id_token

    try:
        info = id_token.verify_oauth2_token(credential, g_requests.Request(), settings.google_client_id)
    except ValueError:
        raise HTTPException(401, "Invalid Google credential")
    if not info.get("email_verified"):
        raise HTTPException(401, "Google email is not verified")
    user = get_storage().upsert_user(info["email"], info.get("name") or info["email"].split("@")[0])
    return _start_session(response, user)


@router.post("/google-code")
def google_code_login(body: GoogleCode, response: Response):
    """Sign in from Mapor's own Google button: redeem the popup's auth code, then verify the ID token as above."""
    if not (settings.google_client_id and settings.google_client_secret):
        raise HTTPException(400, "Google sign-in is not configured")
    import requests

    try:
        r = requests.post("https://oauth2.googleapis.com/token", timeout=10, data={
            "code": body.code,
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "redirect_uri": "postmessage",  # the popup flow's fixed redirect value
            "grant_type": "authorization_code",
        })
    except requests.RequestException:
        raise HTTPException(502, "Could not reach Google")
    token = r.json().get("id_token") if r.ok else None
    if not token:
        raise HTTPException(401, "Invalid Google sign-in")
    return _session_from_id_token(token, response)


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
