from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api import admin_router, auth_router, medicines_router, prescriptions_router, savings_router
from app.core.config import get_settings
from app.core.database import check_database_connection, engine, get_read_db

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Manage FastAPI startup and clean SQLAlchemy pool disposal on shutdown."""
    yield
    engine.dispose()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
