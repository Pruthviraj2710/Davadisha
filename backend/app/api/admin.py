from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Path, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_admin_user
from app.models.admin import User
from app.schemas.admin import (
    AdminDatasetImportResponse,
    AdminImportHistoryResponse,
    AdminMedicineCreateRequest,
    AdminMedicineDetailResponse,
    AdminMedicineListResponse,
    AdminMedicineUpdateRequest,
    AdminOverviewResponse,
    AdminPriceUpdateRequest,
    AdminQualityFilterLiteral,
    ImportDatasetFormatLiteral,
    MedicineCategoryLiteral,
    VerificationStatusLiteral,
)
from app.services.admin_dashboard import (
    MAX_ADMIN_CSV_BYTES,
    AdminConflictError,
    AdminNotFoundError,
    AdminValidationError,
    create_admin_medicine,
    get_admin_medicine_detail,
    get_admin_overview,
    import_admin_csv_dataset,
    list_admin_import_batches,
    list_admin_medicines,
    update_admin_medicine,
    update_admin_medicine_price,
)

router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_admin_user)],
)


@router.get("/overview", response_model=AdminOverviewResponse)
def read_admin_overview(db: Session = Depends(get_db)) -> AdminOverviewResponse:
    """Return real PostgreSQL counts, data-quality metrics, and recent import/audit summaries."""
    return get_admin_overview(db)


@router.get("/medicines", response_model=AdminMedicineListResponse)
def browse_admin_medicines(
    q: str = Query("", max_length=200),
    category: MedicineCategoryLiteral | None = Query(None),
    quality_filter: AdminQualityFilterLiteral = Query("all"),
    verification_status: VerificationStatusLiteral | None = Query(None),
    source: str | None = Query(None, max_length=200),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> AdminMedicineListResponse:
    """Search and filter medicines across catalog, composition completeness, and price verification queues."""
    return list_admin_medicines(
        db,
        q=q,
        category=category,
        quality_filter=quality_filter,
        verification_status=verification_status,
        source=source,
        page=page,
        limit=limit,
    )


@router.get("/medicines/{medicine_id}", response_model=AdminMedicineDetailResponse)
def read_admin_medicine_detail(
    medicine_id: int = Path(..., ge=1),
    db: Session = Depends(get_db),
) -> AdminMedicineDetailResponse:
    """Retrieve complete admin view of a single medicine, including composition gaps and full price history."""
    try:
        return get_admin_medicine_detail(db, medicine_id)
    except AdminNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/medicines", response_model=AdminMedicineDetailResponse, status_code=status.HTTP_201_CREATED)
def create_medicine_record(
    payload: AdminMedicineCreateRequest,
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
) -> AdminMedicineDetailResponse:
    """Create a validated medicine record with audit logging."""
    try:
        return create_admin_medicine(db, payload, admin_user=current_admin)
    except AdminValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except AdminConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.patch("/medicines/{medicine_id}", response_model=AdminMedicineDetailResponse)
def update_medicine_record(
    payload: AdminMedicineUpdateRequest,
    medicine_id: int = Path(..., ge=1),
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
) -> AdminMedicineDetailResponse:
    """Edit an existing medicine record, recompute equivalence hashes, and record an audit log entry."""
    try:
        return update_admin_medicine(db, medicine_id, payload, admin_user=current_admin)
    except AdminNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except AdminValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except AdminConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.put("/medicines/{medicine_id}/price", response_model=AdminMedicineDetailResponse)
def update_medicine_price_record(
    payload: AdminPriceUpdateRequest,
    medicine_id: int = Path(..., ge=1),
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
) -> AdminMedicineDetailResponse:
    """Update a medicine's price with source, date, and explicit verification status."""
    try:
        return update_admin_medicine_price(db, medicine_id, payload, admin_user=current_admin)
    except AdminNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except AdminValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.get("/imports", response_model=AdminImportHistoryResponse)
def read_import_batches(
    limit: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> AdminImportHistoryResponse:
    """List recent real dataset import batch logs."""
    return list_admin_import_batches(db, limit=limit)


@router.post("/imports", response_model=AdminDatasetImportResponse, status_code=status.HTTP_201_CREATED)
async def upload_csv_dataset_import(
    file: UploadFile = File(...),
    dataset_format: ImportDatasetFormatLiteral = Form("indian_medicine_catalog"),
    source_name: str = Form(..., min_length=2, max_length=200),
    source_url: str | None = Form(None, max_length=500),
    licence: str | None = Form(None, max_length=200),
    current_admin: User = Depends(require_admin_user),
    db: Session = Depends(get_db),
) -> AdminDatasetImportResponse:
    """Validate and import a CSV medicine dataset with duplicate protection (prices remain unverified)."""
    raw_bytes = await file.read(MAX_ADMIN_CSV_BYTES + 1)
    if len(raw_bytes) > MAX_ADMIN_CSV_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"CSV file exceeds maximum size limit of {MAX_ADMIN_CSV_BYTES // (1024 * 1024)} MB.",
        )
    try:
        return import_admin_csv_dataset(
            db,
            file_bytes=raw_bytes,
            filename=file.filename or "upload.csv",
            dataset_format=dataset_format,
            source_name=source_name,
            source_url=source_url,
            licence=licence,
            admin_user=current_admin,
        )
    except AdminValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
