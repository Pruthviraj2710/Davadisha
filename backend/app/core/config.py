from functools import lru_cache
from urllib.parse import quote_plus, unquote

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _normalize_postgres_url(raw_url: str) -> str:
    """Normalize PostgreSQL scheme to psycopg and percent-encode unescaped password characters."""
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]

    if "://" not in url:
        return url

    scheme, rest = url.split("://", 1)
    if "/" in rest:
        authority, path_and_query = rest.split("/", 1)
        suffix = "/" + path_and_query
    else:
        authority, suffix = rest, ""

    if "@" in authority:
        userinfo, hostport = authority.rsplit("@", 1)
        if ":" in userinfo:
            user, password = userinfo.split(":", 1)
            encoded_user = quote_plus(unquote(user))
            encoded_password = quote_plus(unquote(password))
            authority = f"{encoded_user}:{encoded_password}@{hostport}"

    return f"{scheme}://{authority}{suffix}"


class Settings(BaseSettings):
    """Application configuration loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "DavaDisha - Affordable Medicine Discovery API"
    API_V1_PREFIX: str = "/api/v1"
    DEBUG: bool = False

    DATABASE_URL: str | None = None
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str = "davadisha"
    POSTGRES_USER: str | None = None
    POSTGRES_PASSWORD: str | None = None

    DB_POOL_SIZE: int = 3
    DB_MAX_OVERFLOW: int = 4
    DB_POOL_TIMEOUT: int = 10
    DB_POOL_RECYCLE: int = 300

    JWT_SECRET_KEY: str | None = None
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 480

    ADMIN_EMAIL: str = "admin@davadisha.local"
    ADMIN_PASSWORD: str = ""

    TESSERACT_CMD: str = "tesseract"
    MAX_OCR_IMAGE_BYTES: int = 10 * 1024 * 1024

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    @model_validator(mode="after")
    def validate_security_settings(self) -> "Settings":
        insecure_placeholders = {
            "change-this-in-production",
            "change-this-in-production-to-a-long-random-secret",
            "dev-secret-change-in-production",
            "secret",
            "changeme",
        }
        secret = (self.JWT_SECRET_KEY or "").strip()
        if not secret or secret.lower() in insecure_placeholders:
            raise ValueError(
                "JWT_SECRET_KEY must be set to a strong non-default secret in backend/.env or environment variables."
            )
        if len(secret.encode("utf-8")) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 bytes long for HS256 signing.")
        self.JWT_SECRET_KEY = secret
        if "*" in self.cors_origins_list:
            raise ValueError("Wildcard '*' in CORS_ORIGINS is not permitted when credentials are enabled.")
        if self.DB_POOL_SIZE < 1 or self.DB_MAX_OVERFLOW < 0:
            raise ValueError("DB_POOL_SIZE must be >= 1 and DB_MAX_OVERFLOW must be >= 0.")
        if self.DB_POOL_TIMEOUT < 1 or self.DB_POOL_RECYCLE < 30:
            raise ValueError("DB_POOL_TIMEOUT must be >= 1 and DB_POOL_RECYCLE must be >= 30.")
        return self

    @model_validator(mode="after")
    def assemble_database_url(self) -> "Settings":
        if self.DATABASE_URL:
            self.DATABASE_URL = _normalize_postgres_url(self.DATABASE_URL)
            return self
        if self.POSTGRES_USER and self.POSTGRES_PASSWORD:
            user = quote_plus(self.POSTGRES_USER)
            password = quote_plus(self.POSTGRES_PASSWORD)
            self.DATABASE_URL = (
                f"postgresql+psycopg://{user}:{password}"
                f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
            )
            return self
        if self.POSTGRES_USER:
            user = quote_plus(self.POSTGRES_USER)
            self.DATABASE_URL = (
                f"postgresql+psycopg://{user}"
                f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
            )
            return self
        raise ValueError(
            "DATABASE_URL (or POSTGRES_USER / POSTGRES_PASSWORD) must be configured in backend/.env or environment variables."
        )

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
