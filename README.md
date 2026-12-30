# Mapor

Color your area. Decide what it means.

Mobile-first web app for classifying geographic areas (starting with Kenyan wards) without GIS skills.

```
frontend/  React + TypeScript + Vite + MapLibre GL JS
backend/   Python + FastAPI, storage interface with a Google Sheets adapter (and a JSON-file adapter for dev)
```

## Run locally

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt -r requirements-dev.txt
.venv\Scripts\python scripts\fetch_geodata.py      # downloads + prepares Kenya boundaries into data/geo
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

```powershell
cd frontend
npm install
npm run dev        # http://localhost:5173, proxies /api to :8000
```

In dev (`MAPOR_ENV=dev`) a plain email sign-in is offered. In production only Google Sign-In is available.

Tests: `cd backend; .venv\Scripts\python -m pytest`

## Architecture notes

- **The browser never talks to Google Sheets.** Only the backend holds the service-account key.
- **Identity** comes only from a signed, httpOnly session cookie. Every project, class and assignment
  call checks ownership on the server; foreign IDs return 404.
- **Storage interface** (`backend/app/storage/repository.py`): `TabularStorage` runs on a
  `SheetsBackend` or `JsonFileBackend`. A PostgreSQL adapter can replace it without frontend changes.
- **Writes are serialized** in one process (run uvicorn with a single worker). Sheets has no transactions.
- **Autosave**: each change has an operation ID (retries are idempotent), carries the `updated_at` the
  client last saw (stale writes are reported as conflicts, not applied), and is kept in localStorage
  until the server confirms it. States: Saving / Saved / Sync delayed / Save failed.
- **Formula injection**: Sheets writes use `RAW` input; CSV exports prefix `= + - @` values with `'`.
- **Geometry** is never stored in Sheets: static GeoJSON in `backend/data/geo`, assignments store unit IDs.
  See `backend/data/geo/PROVENANCE.md` after running the fetch script. Check licensing before commercial use.

## Not built yet

Wallet, credits, M-Pesa and paid analytics (Phase 3); vector tiles; freehand polygon tool; backups job.
