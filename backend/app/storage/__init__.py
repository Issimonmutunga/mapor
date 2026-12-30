from functools import lru_cache

from ..config import settings
from .backends import JsonFileBackend, SheetsBackend
from .repository import Storage, TabularStorage


@lru_cache
def get_storage() -> Storage:
    if settings.storage == "sheets":
        if not (settings.sheets_spreadsheet_id and settings.google_service_account_file):
            raise RuntimeError("Sheets storage needs MAPOR_SHEETS_SPREADSHEET_ID and MAPOR_GOOGLE_SERVICE_ACCOUNT_FILE")
        backend = SheetsBackend(settings.sheets_spreadsheet_id, settings.google_service_account_file)
    else:
        backend = JsonFileBackend(settings.json_path)
    return TabularStorage(backend)
