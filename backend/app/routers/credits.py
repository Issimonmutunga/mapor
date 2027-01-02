import json

from fastapi import APIRouter, HTTPException, Request

from ..config import settings
from ..credits import MAP_DOWNLOAD_COST, PACKS, pack
from .. import paystack
from ..models import PaystackStart, PaystackVerify, TestTopUp
from ..security import CurrentUser
from ..storage import get_storage

router = APIRouter(prefix="/api/credits", tags=["credits"])


def _payments_enabled() -> bool:
    return paystack.enabled()


@router.get("")
def wallet(user: dict = CurrentUser):
    storage = get_storage()
    return {
        "balance": storage.credit_balance(user["user_id"]),
        "packs": PACKS,
        "map_download_cost": MAP_DOWNLOAD_COST,
        "payments_enabled": _payments_enabled(),
        "test_topups": settings.is_dev,
        "history": [
            {k: r[k] for k in ("transaction_id", "transaction_type", "amount", "reference", "status", "created_at")}
            for r in storage.credit_history(user["user_id"])
        ],
    }


@router.post("/test-topup")
def test_topup(body: TestTopUp, user: dict = CurrentUser):
    """Development only: add a pack's credits without payment. Idempotent on `reference`."""
    if not settings.is_dev:
        raise HTTPException(404)
    p = pack(body.pack_id)
    if not p:
        raise HTTPException(400, "Unknown pack")
    storage = get_storage()
    storage.add_credits(user["user_id"], p["credits"], "test_topup", f"test:{body.reference}")
    return {"balance": storage.credit_balance(user["user_id"])}


@router.post("/paystack/start")
def paystack_start(body: PaystackStart, user: dict = CurrentUser):
    """Create a Paystack checkout for a pack; the browser goes to `authorization_url`."""
    if not paystack.enabled():
        raise HTTPException(503, "Payments are not open yet")
    try:
        return paystack.start(user, body.pack_id)
    except paystack.PaystackError as e:
        raise HTTPException(502, str(e))


@router.post("/paystack/verify")
def paystack_verify(body: PaystackVerify, user: dict = CurrentUser):
    """Called when Paystack sends the buyer back to /credits. Safe to repeat."""
    if not paystack.enabled():
        raise HTTPException(503, "Payments are not open yet")
    try:
        result = paystack.confirm(body.reference, user["user_id"])
    except paystack.PaystackError as e:
        raise HTTPException(400, str(e))
    return {**result, "balance": get_storage().credit_balance(user["user_id"])}


@router.post("/paystack/webhook")
async def paystack_webhook(request: Request):
    """Paystack's server-to-server notice. Signed with our secret key; credits are added once."""
    raw = await request.body()
    if not paystack.enabled() or not paystack.valid_signature(raw, request.headers.get("x-paystack-signature", "")):
        raise HTTPException(401, "Bad signature")
    event = json.loads(raw or b"{}")
    reference = str((event.get("data") or {}).get("reference") or "")
    if event.get("event") == "charge.success" and reference.startswith("mapor_"):
        try:
            paystack.confirm(reference)  # re-checks with Paystack's API rather than trusting the body
        except paystack.PaystackError:
            pass  # not ours or not a match: acknowledge so Paystack stops retrying
    return {"ok": True}
