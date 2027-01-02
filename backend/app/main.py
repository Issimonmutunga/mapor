from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .routers import auth, credits, geography, maps, projects
from .security import GuardMiddleware
from .storage import get_storage

@asynccontextmanager
async def lifespan(_app):
    get_storage()  # fail fast on bad storage configuration
    yield


app = FastAPI(lifespan=lifespan, title="Mapor API", version="0.1.0",
              docs_url="/api/docs" if settings.is_dev else None, redoc_url=None, openapi_url="/api/openapi.json")

app.add_middleware(GuardMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-Mapor"],
)

app.include_router(auth.router)
app.include_router(geography.router)
app.include_router(projects.router)
app.include_router(credits.router)
app.include_router(maps.router)


@app.get("/api/health")
def health():
    return {"ok": True, "storage": settings.storage}
