# DavaDisha Production Deployment Runbook

This guide captures the verified runtime, database, OCR, security, and static hosting requirements observed in this repository.

## 1. Runtime & Dependency Versions

- **Backend**: Python 3.13 + FastAPI `0.168.4`, Starlette `1.11.2`, Uvicorn `0.34.0`, SQLAlchemy `2.0.36`, `psycopg[binary] 3.2.3`, Alembic `1.14.0`, Pydantic `2.14.4`, `python-multipart 0.0.37`, `PyJWT 2.15.1`, `bcrypt 4.2.1`, `Pillow 13.0.0`, `pytesseract 0.3.13`, `pymupdf 2.2` (`backend/requirements.txt` for production runtime; `backend/requirements-dev.txt` adds `pytest 9.2.0` and `httpx 0.28.1` for tests).
- **Frontend**: Node.js + npm lockfile (`frontend/package-lock.json`), React `18.3.1`, Vite `6.4.6` (`npm ci && npm run build`).
- **System OCR Dependencies (Backend Host)**:
  - `tesseract-ocr` binary (verified locally on Tesseract `5.5.5` with English language traineddata) and MuPDF native runtime bundled by `pymupdf`.
  - If installing on Debian/Ubuntu containers: `apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng libpq5`.

## 2. Database, Extensions & Storage Sizing

- **PostgreSQL Extensions** (`database/init/01_extensions.sql`):
  - `CREATE EXTENSION IF NOT EXISTS pg_trgm;`
  - `CREATE EXTENSION IF NOT EXISTS unaccent;`
- **Schema Migrations**: Run sequentially from `backend/` using Alembic:
  - `alembic upgrade head` (applies `0001` initial schema, `0002` normalized composition/sources/audit history, `0003` redundant constraint removal, `0004` redundant non-unique index removal).
- **Measured Footprint**:
  - Normalized dataset (`255,125` medicines + `313,448` ingredient links + current pricing): **`394 MB`** on PostgreSQL after migration `0004`, fitting within a `500 MB` free PostgreSQL tier.
- **Memory & Connection Pool**:
  - `backend/app/core/database.py` caps the SQLAlchemy pool to `pool_size=5`, `max_overflow=5` (`10` max connections per process) with `pool_pre_ping=True`, `pool_recycle=300`, `connect_timeout=8`, and TCP keepalives.
  - Recommend `>= 512 MB` RAM on the API container to handle concurrent 25 MP / 10-page OCR image decoding safely.

## 3. Required Environment Variables

### Backend (`backend/.env` or container environment)
- `DATABASE_URL` (or `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`): Use SSL (`?sslmode=require`) when connecting over public networks.
- `JWT_SECRET_KEY`: High-entropy secret `>= 32` UTF-8 bytes; startup rejects defaults/placeholders.
- `JWT_ALGORITHM=HS256`, `JWT_EXPIRE_MINUTES=480`.
- `CORS_ORIGINS`: Comma-separated exact HTTPS origin(s) of the deployed frontend (wildcard `*` is rejected).
- `TESSERACT_CMD=tesseract`, `MAX_OCR_IMAGE_BYTES=10485760`.
- `DEBUG=false` (disables `/docs`, `/redoc`, and `/openapi.json` in production).
- **Session & Logout Model (`JWT_EXPIRE_MINUTES=480`)**:
  - `AuthContext.tsx` stores tokens strictly in browser `sessionStorage` and removes them on client sign-out.
  - Backend verification (`backend/app/core/security.py`) validates signature, `exp` (`480` minutes default), and live DB `is_active` / `role` / `email` on every protected call (`require_admin_user`, `get_current_user`), without a server-side token revocation blocklist. A previously issued JWT remains accepted until expiry unless the user is deactivated, their role changes, or `JWT_SECRET_KEY` rotates; lower `JWT_EXPIRE_MINUTES` in high-sensitivity environments.
- **Reverse Proxy & Rate-Limiting Configuration**:
  - `backend/app/core/rate_limit.py` enforces sliding-window IP limits for login, registration, OCR uploads (`15 / 300s`), and OCR rematches (`40 / 300s`) using `request.client.host` (ignoring spoofable forwarding headers by default) inside single-process memory.
  - When deploying behind a managed TLS reverse proxy (Render, Railway, Fly, Nginx), run Uvicorn with `--workers 1 --proxy-headers --forwarded-allow-ips=<TRUSTED_PROXY_IPS>` so `request.client.host` reflects the real client IP rather than collapsing all traffic onto one proxy IP. Multi-worker or auto-scaled deployments require replacing the in-memory store with Redis plus edge rate limiting.

### Frontend (`frontend/.env` at build time)
- `VITE_API_BASE_URL`: HTTPS base URL of the deployed FastAPI API (no trailing slash).
- `VITE_API_PREFIX=/api/v1`

## 4. Production Startup & SPA Hosting

- **Backend**:
  ```bash
  cd backend
  alembic upgrade head
  uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
  ```
- **Frontend**:
  ```bash
  cd frontend
  npm ci
  npm run build
  ```
  Serve `frontend/dist/` over HTTPS with SPA fallback (`/* -> /index.html` HTTP `200`, `robots.txt` and `favicon.svg` served directly) and recommended security headers:
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: geolocation=(self), camera=(), microphone=()`

## 5. Clean Production Catalog Export Procedure (Sanitized Dump)

Never export development `users` (names, emails, bcrypt `password_hash` values), personal `audit_logs` (saved comparisons / QA test entries), `search_history`, or local QA databases directly to production. Use a **temporary staging database copy** derived from `davadisha_optimized` so `ON DELETE SET NULL` cleanly preserves all `255,125` medicines, prices, ingredients, manufacturers, `medicine_sources`, and `data_import_batches` provenance without modifying local databases:

1. **Snapshot `davadisha_optimized` locally** (outside the Git repository):
   ```bash
   pg_dump --dbname="$LOCAL_OPTIMIZED_DATABASE_URL" --format=custom --no-owner --no-privileges -f /tmp/davadisha_staging.dump
   ```
2. **Restore into an isolated local staging database and strip personal/QA rows**:
   ```bash
   createdb -h localhost davadisha_prod_export
   pg_restore --no-owner --no-privileges -d davadisha_prod_export /tmp/davadisha_staging.dump
   psql -h localhost -d davadisha_prod_export <<'SQL'
   BEGIN;
   DELETE FROM audit_logs;
   DELETE FROM search_history;
   DELETE FROM users;
   COMMIT;
   VACUUM ANALYZE;
   SQL
   ```
   - Deleting `users` triggers `ON DELETE SET NULL` on `data_import_batches.imported_by`, preserving import metadata (`data_import_batches` and `medicine_sources`) without orphan foreign-key errors.
   - Verify row preservation before exporting (`255,125` `medicines`, `0` `users`, `0` `audit_logs`, `0` `search_history`).
3. **Create the sanitized production dump and clean up local temporary files**:
   ```bash
   pg_dump -h localhost -d davadisha_prod_export --format=custom --no-owner --no-privileges -f /tmp/davadisha_prod_clean.dump
   dropdb -h localhost davadisha_prod_export
   rm -f /tmp/davadisha_staging.dump
   ```
4. **Restore into managed production PostgreSQL & seed a fresh production administrator**:
   - Ensure `pg_trgm` and `unaccent` exist in the target production database (`database/init/01_extensions.sql`).
   - Run `pg_restore --no-owner --no-privileges --dbname="$PROD_DATABASE_URL" /tmp/davadisha_prod_clean.dump`, confirm `alembic current` is `0004_drop_redundant_indexes`, then remove `/tmp/davadisha_prod_clean.dump`.
   - Seed fresh production admin credentials solely from runtime deployment environment variables (`ADMIN_EMAIL` / strong generated `ADMIN_PASSWORD`), never reusing local dev/QA credentials.

## 6. Catalog Data Ingestion & Licensing Verification

- Initial ingestion script (`data/scripts/ingest_real_data.py`): run `.venv/bin/python ../data/scripts/ingest_real_data.py` from `backend/`.
- **Dataset Attribution & Licensing Summary** (verbatim MIT notice and full rights analysis in `data/README.md`):
  - `data/raw/janaushadhi_pmbi.csv` & `janaushadhi_full.csv`: PMBJP / PMBI public rate card data (`verified` status, `Public Government Rate Card (PMBI)`); GitHub mirror `GamerxD01/Dawa-Daam` is Apache-2.0 licensed.
  - `data/raw/indian_medicine_data.csv`: Packaged via `junioralive/Indian-Medicine-Dataset` under the **MIT License** (`Copyright (c) 2024 JuniorAlive`), imported with `unverified` status (`Indian Medicine Catalog (1mg public dataset)`).
  - **Unresolved third-party redistribution rights**: Do not assume non-commercial or portfolio use confers upstream platform (`1mg`) or manufacturer redistribution permissions; preserve attribution and consult upstream terms or migrate to authorized commercial/public feeds before public commercial deployment.
