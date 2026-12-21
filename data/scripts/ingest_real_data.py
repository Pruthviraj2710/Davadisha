#!/usr/bin/env python3
"""
CLI script to ingest real PMBJP Jan Aushadhi and Indian Medicine CSV datasets
into PostgreSQL and seed the initial admin user.

Usage (from backend/):
  .venv/bin/python ../data/scripts/ingest_real_data.py
  .venv/bin/python ../data/scripts/ingest_real_data.py --indian-limit 25000
"""
from __future__ import annotations

import argparse
from pathlib import Path
import sys

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import select  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models import User  # noqa: E402
from app.services.import_service import RealDataImporter, refresh_all_search_vectors  # noqa: E402


def ensure_admin_user(db) -> User:
    settings = get_settings()
    existing = db.execute(select(User).where(User.email == settings.ADMIN_EMAIL)).scalar_one_or_none()
    if existing:
        return existing
    if not settings.ADMIN_PASSWORD:
        raise RuntimeError("ADMIN_PASSWORD must be set in backend/.env before seeding a new admin user.")
    admin = User(
        email=settings.ADMIN_EMAIL,
        name="DavaDisha Administrator",
        password_hash=hash_password(settings.ADMIN_PASSWORD),
        role="admin",
        is_active=True,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    return admin


def _resolve_indian_csv_path(raw_dir: Path, explicit_path: str | None) -> Path:
    if explicit_path:
        return Path(explicit_path).expanduser().resolve()
    preferred = raw_dir / "indian_medicines.csv"
    if preferred.exists():
        return preferred
    return raw_dir / "indian_medicine_data.csv"


def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest real Indian medicine and Jan Aushadhi datasets.")
    parser.add_argument(
        "--indian-limit",
        type=int,
        default=None,
        help="Optional row limit for the Indian medicines CSV (defaults to importing all rows).",
    )
    parser.add_argument(
        "--indian-file",
        type=str,
        default=None,
        help="Optional path to Indian medicines CSV (defaults to data/raw/indian_medicines.csv or data/raw/indian_medicine_data.csv).",
    )
    args = parser.parse_args()

    raw_dir = ROOT_DIR / "data" / "raw"
    pmbi_files = [
        raw_dir / "janaushadhi_pmbi.csv",
        raw_dir / "janaushadhi_full.csv",
    ]
    indian_file = _resolve_indian_csv_path(raw_dir, args.indian_file)

    with SessionLocal() as db:
        admin = ensure_admin_user(db)
        importer = RealDataImporter(db)

        for pmbi_path in pmbi_files:
            if pmbi_path.exists():
                stats = importer.import_jan_aushadhi_csv(pmbi_path, imported_by=admin.id)
                print(
                    f"[Jan Aushadhi] {pmbi_path.name}: total={stats.total}, "
                    f"inserted={stats.inserted}, skipped={stats.skipped}"
                )
            else:
                print(f"[Jan Aushadhi] Skipping missing file: {pmbi_path}")

        if indian_file.exists():
            stats = importer.import_indian_medicine_csv(
                indian_file,
                imported_by=admin.id,
                limit=args.indian_limit,
            )
            print(
                f"[Indian Medicines] {indian_file.name}: total={stats.total}, "
                f"inserted={stats.inserted}, skipped={stats.skipped}"
            )
        else:
            print(f"[Indian Medicines] Skipping missing file: {indian_file}")

        print("Refreshing PostgreSQL full-text search vectors...")
        refresh_all_search_vectors(db)
        print("Done.")


if __name__ == "__main__":
    main()
