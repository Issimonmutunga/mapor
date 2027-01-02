"""Paystack: hosted checkout for credit packs (cards and M-Pesa), verified server-side.

Flow: `start` creates a transaction with our own reference and metadata, the browser goes to
Paystack's checkout, then returns to /credits. Credits are only added after `confirm` checks the
transaction with Paystack's API (on return, or from the signed webhook): it must be successful, in
KES, for exactly the pack's price, and belong to the signed-in user. The ledger reference is the
Paystack reference, so the return page and the webhook add the credits once between them.
"""

from __future__ import annotations

import hashlib
import hmac
import uuid

import requests

from .config import settings
from .credits import pack
from .storage import get_storage

API = "https://api.paystack.co"


class PaystackError(Exception):
    pass


def enabled() -> bool:
    return bool(settings.paystack_secret_key)


def _headers() -> dict:
    return {"Authorization": f"Bearer {settings.paystack_secret_key}", "Content-Type": "application/json"}


def start(user: dict, pack_id: str) -> dict:
    p = pack(pack_id)
    if not p:
        raise PaystackError("Unknown pack")
    reference = f"mapor_{uuid.uuid4().hex[:20]}"
    try:
        r = requests.post(f"{API}/transaction/initialize", headers=_headers(), timeout=15, json={
            "email": user["email"],
            "amount": p["price_kes"] * 100,  # Paystack amounts are in the currency's subunit (cents)
            "currency": "KES",
            "reference": reference,
            "callback_url": f"{settings.site_url}/credits",
            "channels": ["card", "mobile_money"],
            "metadata": {"user_id": user["user_id"], "pack_id": p["pack_id"], "credits": p["credits"],
                         "price_kes": p["price_kes"]},
        })
        body = r.json()
    except (requests.RequestException, ValueError):
        raise PaystackError("Could not reach Paystack")
    if not r.ok or not body.get("status"):
        raise PaystackError(body.get("message") or "Paystack refused the payment")
    return {"authorization_url": body["data"]["authorization_url"], "reference": reference}


def confirm(reference: str, user_id: str | None = None) -> dict:
    """Check a transaction with Paystack and add its credits once. Returns {status, credits_added}."""
    try:
        r = requests.get(f"{API}/transaction/verify/{reference}", headers=_headers(), timeout=15)
        body = r.json()
    except (requests.RequestException, ValueError):
        raise PaystackError("Could not reach Paystack")
    data = body.get("data") or {}
    if not r.ok or not body.get("status"):
        raise PaystackError(body.get("message") or "Unknown payment")
    if data.get("status") != "success":
        return {"status": data.get("status") or "pending", "credits_added": 0}

    meta = data.get("metadata") or {}
    owner = str(meta.get("user_id") or "")
    p = pack(str(meta.get("pack_id") or ""))
    if not owner or (user_id and owner != user_id):
        raise PaystackError("This payment belongs to another account")
    # Credit what was actually paid for: the amount and currency must match the pack at purchase time.
    credits, price = int(meta.get("credits") or 0), int(meta.get("price_kes") or 0)
    if not p or credits <= 0 or data.get("currency") != "KES" or int(data.get("amount") or 0) != price * 100:
        raise PaystackError("Payment does not match a credit pack")
    _, created = get_storage().add_credits(owner, credits, "deposit", f"paystack:{reference}")
    return {"status": "success", "credits_added": credits if created else 0}


def valid_signature(raw: bytes, signature: str) -> bool:
    expected = hmac.new(settings.paystack_secret_key.encode(), raw, hashlib.sha512).hexdigest()
    return bool(signature) and hmac.compare_digest(expected, signature)
