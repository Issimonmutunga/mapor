from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """All configuration comes from MAPOR_* environment variables (or backend/.env)."""

    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_prefix="MAPOR_", extra="ignore")

    env: str = "dev"  # dev | prod
    secret_key: str = "dev-insecure-change-me"

    # Storage adapter: "json" (local file, for development) or "sheets" (central Google Sheet).
    storage: str = "json"
    json_path: Path = BACKEND_DIR / "data" / "dev_store.json"
    sheets_spreadsheet_id: str = ""
    google_service_account_file: str = ""
    # Alternative for hosts without secret files: the service-account key JSON itself.
    google_service_account_json: str = ""

    # Google Sign-In (OAuth client ID of the web app). Empty disables Google login.
    google_client_id: str = ""
    # OAuth client secret. Set it to use Mapor's own styled Google button (auth-code popup flow);
    # empty keeps Google's standard button. Backend only, never sent to the browser.
    google_client_secret: str = ""

    # Paystack (credit deposits; cards and M-Pesa). Secret key stays on the backend. Empty: deposits closed.
    paystack_secret_key: str = ""
    # Public site address, for Paystack's return link. Defaults to the first CORS origin.
    public_url: str = ""

    cors_origins: str = "http://localhost:5173"
    geo_dir: Path = BACKEND_DIR / "data" / "geo"

    session_max_age: int = 60 * 60 * 24 * 14
    rate_limit_per_minute: int = 300
    auth_rate_limit_per_minute: int = 20
    max_body_bytes: int = 256_000
    # Behind Vercel/Render the socket address is the proxy's; use X-Forwarded-For instead.
    trust_proxy: bool = False

    @property
    def site_url(self) -> str:
        return (self.public_url or self.cors_origins.split(",")[0]).strip().rstrip("/")

    @property
    def is_dev(self) -> bool:
        return self.env == "dev"


settings = Settings()

if not settings.is_dev and settings.secret_key == "dev-insecure-change-me":
    raise RuntimeError("MAPOR_SECRET_KEY must be set outside development")
