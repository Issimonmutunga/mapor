from fastapi import APIRouter, HTTPException

from ..config import settings
from ..credits import MAP_DOWNLOAD_COST, PACKS, pack
from ..models import TestTopUp
from ..security import CurrentUser
from ..storage import get_storage

router = APIRouter(prefix="/api/credits", tags=["credits"])


def _payments_enabled() -> bool:
    # No payment provider is connected yet. Until one is, only the dev-only test top-up adds credits.
    return False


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
