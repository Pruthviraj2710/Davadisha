from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api import admin_router, auth_router, medicines_router, prescriptions_router, savings_router
from app.core.config import get_settings
from app.core.database import check_database_connection, engine, get_read_db

settings = get_settings()
SENSITIVE_NO_STORE_PREFIXES = (
    f"{settings.API_V1_PREFIX}/auth",
    f"{settings.API_V1_PREFIX}/admin",
    f"{settings.API_V1_PREFIX}/savings",
    f"{settings.API_V1_PREFIX}/prescriptions",
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Manage FastAPI startup and clean SQLAlchemy pool disposal on shutdown."""
    yield
    engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.DEBUG else None,
    redoc_url="/redoc" if settings.DEBUG else None,
    openapi_url="/openapi.json" if settings.DEBUG else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Attach HTTP security headers and prevent caching of auth, admin, savings, and OCR endpoints."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith(SENSITIVE_NO_STORE_PREFIXES):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
    return response

app.include_router(auth_router, prefix=settings.API_V1_PREFIX)
app.include_router(admin_router, prefix=settings.API_V1_PREFIX)
app.include_router(medicines_router, prefix=settings.API_V1_PREFIX)
app.include_router(prescriptions_router, prefix=settings.API_V1_PREFIX)
app.include_router(savings_router, prefix=settings.API_V1_PREFIX)


@app.get("/health", tags=["health"])
@app.get(f"{settings.API_V1_PREFIX}/health", tags=["health"])
def health_check(db: Session = Depends(get_read_db)) -> dict[str, str]:
    """Verify API readiness and live PostgreSQL connectivity."""
    try:
        is_connected = check_database_connection(db)
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database connection failed.",
        ) from exc

    if not is_connected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database health check returned unexpected result.",
        )

    return {
        "status": "ok",
        "database": "connected",
        "service": settings.APP_NAME,
    }
