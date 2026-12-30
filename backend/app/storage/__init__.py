from functools import lru_cache

from ..config import settings
from .backends import JsonFileBackend, SheetsBackend
from .repository import Storage, TabularStorage


@lru_cache
def get_storage() -> Storage:
    if settings.storage == "sheets":
        has_key = settings.google_service_account_file or settings.google_service_account_json
        if not (settings.sheets_spreadsheet_id and has_key):
            raise RuntimeError("Sheets storage needs MAPOR_SHEETS_SPREADSHEET_ID and "
                               "MAPOR_GOOGLE_SERVICE_ACCOUNT_JSON (or _FILE)")
        backend = SheetsBackend(settings.sheets_spreadsheet_id, settings.google_service_account_file,
                                settings.google_service_account_json)
    else:
        backend = JsonFileBackend(settings.json_path)
    return TabularStorage(backend)
