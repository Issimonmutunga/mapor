"""Credit packs and prices. Credits are bought on the deposits page and spent on paid features.

One credit = one poster map download. Change packs here; the deposits page reads them from the API.
"""

PACKS: list[dict] = [
    {"pack_id": "starter", "name": "Starter", "credits": 3, "price_kes": 300},
    {"pack_id": "standard", "name": "Standard", "credits": 10, "price_kes": 800},
    {"pack_id": "studio", "name": "Studio", "credits": 25, "price_kes": 1750},
]

MAP_DOWNLOAD_COST = 1


def pack(pack_id: str) -> dict | None:
    return next((p for p in PACKS if p["pack_id"] == pack_id), None)
