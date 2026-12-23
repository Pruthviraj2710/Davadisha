from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db, get_read_db
from app.core.security import get_current_user
from app.models.admin import User
from app.schemas.savings import (
    RecordComparisonRequest,
    SavedComparisonRecordResponse,
    SavingsDashboardResponse,
)
from app.services.savings_dashboard import (
    ComparisonConflictError,
    ComparisonNotFoundError,
    ComparisonValidationError,
    get_savings_dashboard,
    record_explicit_comparison,
)

router = APIRouter(prefix="/savings", tags=["savings"])


@router.get("/dashboard", response_model=SavingsDashboardResponse)
def fetch_savings_dashboard(
    date_from: date | None = Query(None, description="Inclusive start calendar date (YYYY-MM-DD)"),
    date_to: date | None = Query(None, description="Inclusive end calendar date (YYYY-MM-DD)"),
    medicine: str | None = Query(None, max_length=200, description="Filter by original or alternative medicine name/ID"),
    verified_alternative_only: bool = Query(False, description="Restrict to verified alternative prices only"),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_read_db),
) -> SavingsDashboardResponse:
    """Return aggregated savings metrics, monthly chart series, and persisted comparison history for the signed-in user."""
    try:
        return get_savings_dashboard(
            db,
            user_id=int(current_user.id),
            date_from=date_from,
            date_to=date_to,
            medicine=medicine,
            verified_alternative_only=verified_alternative_only,
            limit=limit,
        )
    except ComparisonValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/comparisons", response_model=SavedComparisonRecordResponse, status_code=status.HTTP_201_CREATED)
def create_comparison_record(
    payload: RecordComparisonRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SavedComparisonRecordResponse:
    """Persist a verified exact-composition comparison snapshot owned by the authenticated user."""
    try:
        return record_explicit_comparison(
            db,
            user_id=int(current_user.id),
            reference_medicine_id=payload.reference_medicine_id,
            alternative_medicine_id=payload.alternative_medicine_id,
        )
    except ComparisonValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except ComparisonNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ComparisonConflictError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
