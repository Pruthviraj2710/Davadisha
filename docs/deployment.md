# DavaDisha Production Deployment Runbook

This guide captures the verified runtime, database, OCR, security, Docker, and Render deployment configuration observed in this repository.

## 1. Runtime & Dependency Versions

- **Backend**: Python `3.13.7` + FastAPI `0.168.4`, Starlette `1.11.2`, Uvicorn `0.34.0`, SQLAlchemy `2.0.36`, `psycopg[binary] 3.2.3`, Alembic `1.14.0`, Pydantic `2.14.4`, `python-multipart 0.0.37`, `PyJWT 2.15.1`, `bcrypt 4.2.1`, `Pillow 13.0.0`, `pytesseract 0.3.13`, `pymupdf 2.2` (`backend/requirements.txt` for production runtime; `backend/requirements-dev.txt` adds `pytest 9.2.0` and `httpx 0.28.1` for tests).
- **Frontend**: Node.js + npm lockfile (`frontend/package-lock.json`), React `18.3.1`, Vite `6.4.6` (`npm ci && npm run build`).
- **System OCR Dependencies (Backend Container)**:
  - `backend/Dockerfile` uses `python:3.13.7-slim-bookworm`, runs as non-root user `appuser` (`uid 10001`), and installs `ca-certificates`, `tesseract-ocr`, and `tesseract-ocr-eng` (`backend/app/services/prescription_ocr.py` runs `tesseract` `--psm 6` without non-English language packs; `pymupdf` bundles MuPDF and `psycopg[binary]` bundles `libpq`).
- **Pillow Advisory Assessment (`CVE-2026-137940` / `GHSA-rr9w-vmjp-9cg9`)**:
  - `pip-audit` reports one open upstream zero-fix advisory on `Pillow==13.0.0` involving `PIL.ImageMath` integer division/modulo.
  - Codebase audit of `backend/app/services/prescription_ocr.py` confirms `PIL.ImageMath` is **never imported or invoked** (`Image`, `ImageOps`, `ImageFilter` only, after `25 MP` pixel-cap and format verification), so OCR uploads cannot reach the affected code path. Still upgrade `Pillow` as soon as an upstream fix above `13.0.0` releases.

## 2. Database, Aiven TLS & Connection Pool Limits

- **Provisioned Aiven PostgreSQL (`defaultdb`)**:
  - Free plan, PostgreSQL `18.7`, `1 GB` storage (`394 MB` optimized catalog footprint fits cleanly), `20` total connection limit.
  - Required extensions (`database/init/01_extensions.sql`): `pg_trgm` and `unaccent`.
  - Migrations: `alembic upgrade head` applies `0001` through `0004_drop_redundant_indexes`. **Do not** run automatic migrations, raw CSV ingestion, or admin seeding inside container startup (`backend/Dockerfile` runs Uvicorn only).
- **Conservative Pool Limits (`backend/app/core/database.py` & `config.py`)**:
  - Defaults: `DB_POOL_SIZE=3`, `DB_MAX_OVERFLOW=4` (`7` max connections per Uvicorn worker), `DB_POOL_TIMEOUT=10`, `DB_POOL_RECYCLE=300`, `pool_pre_ping=True`, `connect_timeout=8`, and TCP keepalives (`idle=30`, `interval=10`, `count=3`).
  - Keeping max connections at `7` per container allows a brief Render rolling-deploy overlap (`2` containers = `14` connections) while reserving `>= 6` slots on Aiven's `20`-connection ceiling for Aiven management/monitoring and one-off CLI operations.
- **TLS `verify-full` Connection Format**:
  - `_normalize_postgres_url` in `backend/app/core/config.py` normalizes `postgres://` or `postgresql://` to `postgresql+psycopg://`, percent-encodes credentials, and preserves query parameters including `sslmode=verify-full&sslrootcert=/etc/secrets/ca.pem`.

## 3. Render Free 512 MB Docker Web Service Configuration (Manual Dashboard)

Prefer manual Render Dashboard configuration rather than `render.yaml` to avoid unintended service or paid-tier provisioning.

### Service Settings
- **Service Type**: `Web Service`
- **Repository**: `Pruthviraj2710/Davadisha`
- **Branch**: `main`
- **Root Directory**: `backend`
- **Runtime**: `Docker`
- **Instance Type**: `Free` (`512 MB` RAM, shared CPU)
- **Dockerfile Path**: `Dockerfile` (resolved relative to Root Directory `backend`, i.e., `backend/Dockerfile`)
- **Docker Build Context Directory**: `.` (resolved inside `backend/`, where `backend/.dockerignore` excludes `.env*`, `.venv`, `tests/`, raw datasets, dumps, and secrets)
- **Docker Command**: Leave blank to use `backend/Dockerfile` `CMD` (`uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-10000}" --workers 1 --proxy-headers ...`).
- **Health Check Path**: `/api/v1/health`
  - Executes `SELECT 1` against PostgreSQL via `check_database_connection` (`backend/app/main.py`) and returns HTTP `200` (`{"status": "ok", "database": "connected", ...}`) or HTTP `503` if PostgreSQL is unreachable (`backend/app/api/prescriptions.py` offloads blocking OCR to AnyIO's threadpool so health probes stay non-blocking).
  - Note: Render Free web services spin down after ~15 minutes of inactivity, so cold first requests take ~30–60 seconds while the container starts.

### Secret Files (Render Dashboard -> Environment -> Secret Files)
- **Filename**: `/etc/secrets/ca.pem` (or enter `ca.pem` when Render mounts Secret Files at `/etc/secrets/ca.pem`)
- **Contents**: Paste the exact Aiven PostgreSQL Project CA Certificate PEM downloaded from the Aiven console.

### Mandatory Environment Variables (`backend/app/core/config.py`)

| Variable | Example / Production Value | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://<AIVEN_USER>:<AIVEN_PASSWORD>@<AIVEN_HOST>:<PORT>/defaultdb?sslmode=verify-full&sslrootcert=/etc/secrets/ca.pem` | Store as a Secret; URL-encode special characters or rely on `_normalize_postgres_url`. |
| `JWT_SECRET_KEY` | `<64-char random secret>` | Required; `config.py` rejects placeholders and values shorter than 32 UTF-8 bytes. |
| `JWT_ALGORITHM` | `HS256` | Signed access-token algorithm. |
| `JWT_EXPIRE_MINUTES` | `480` | Token TTL in minutes (client logout clears `sessionStorage`; backend checks `exp`, `is_active`, `role`, `email`). |
| `CORS_ORIGINS` | `https://<your-frontend-domain>` | Exact comma-separated HTTPS origin(s) of the deployed SPA; wildcard `*` is rejected at startup. |
| `DEBUG` | `false` | Disables `/docs`, `/redoc`, and `/openapi.json` in production (`main.py`). |
| `TESSERACT_CMD` | `tesseract` | Resolves to `/usr/bin/tesseract` installed in `backend/Dockerfile`. |
| `MAX_OCR_IMAGE_BYTES` | `10485760` | 10 MiB max prescription upload ceiling (`MAX_PDF_PAGES=10`, `MAX_OCR_IMAGE_PIXELS=25000000`). |
| `DB_POOL_SIZE` | `3` | Optional override (default `3`). |
| `DB_MAX_OVERFLOW` | `4` | Optional override (default `4`, max `7` connections/container). |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10` | Optional override; defaults in `Dockerfile` to private/CGNAT proxy CIDRs (never `*`). |

## 4. Proxy Headers, Rate Limiting & 512 MB Memory Safeguards

- **Render Reverse Proxy & Uvicorn `--proxy-headers` Verification**:
  - Inspected `uvicorn.middleware.proxy_headers.ProxyHeadersMiddleware` (Uvicorn `0.34.0`): setting `--forwarded-allow-ips="*"` triggers `always_trust=True`, which returns the **leftmost** `X-Forwarded-For` entry (`x_forwarded_for_hosts[0]`) and trusts arbitrary client-injected headers.
  - Because Render fronts traffic via Cloudflare + Render's internal reverse proxy, `backend/Dockerfile` sets `FORWARDED_ALLOW_IPS` by default to private/CGNAT CIDRs (`127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,100.64.0.0/10`). Uvicorn then walks `X-Forwarded-For` **right-to-left**, stripping trusted internal hops without blindly accepting client-spoofed headers.
  - Caveat: Without adding Cloudflare edge CIDRs (which can share POP IPs across users), rate limits key against the upstream edge hop after Render's private LB; only add trusted edge ranges or Redis rate limiting if stricter per-client separation is required behind a verified CDN.
- **512 MB RAM OCR Budget (`backend/app/services/prescription_ocr.py`)**:
  - Measured FastAPI + OCR import baseline locally: `117.3 MiB` RSS.
  - `_ocr_pdf_stream` renders and OCRs multi-page PDFs **one page at a time** and explicitly closes intermediate PIL buffers (`231.0 MiB` measured RSS across a 10-page A4 PDF vs `366.9 MiB` before streaming).
  - `_ocr_semaphore` (`OCR_MAX_CONCURRENT_JOBS = 1`, `15s` acquire timeout) limits simultaneous Tesseract executions to prevent concurrent 512 MB OOM kills, returning HTTP `503` if the single OCR slot remains saturated, while `run_in_threadpool` keeps `/api/v1/health` non-blocking.
- **Container Startup Verification & Troubleshooting**:
  - Startup logs should show `Uvicorn running on http://0.0.0.0:10000` (or Render `$PORT`) with zero `ValueError` from `Settings`.
  - If health check fails `503`: verify `/etc/secrets/ca.pem` exists under Render Secret Files, confirm `DATABASE_URL` includes `?sslmode=verify-full&sslrootcert=/etc/secrets/ca.pem`, and test PostgreSQL firewall/allowlist access from Render.
  - If CORS blocks browser requests: verify `CORS_ORIGINS` matches the deployed frontend's exact `https://` scheme and host with no trailing slash.
  - If OCR returns `503`: inspect `/api/v1/health` first; if only OCR fails with `Tesseract OCR executable was not found`, verify the service built with **Runtime = Docker** (`backend/Dockerfile`) rather than Render's native Python buildpack.

## 5. Frontend SPA Hosting Build Variables

- Build-time `frontend/.env` / hosting platform environment variables:
  - `VITE_API_BASE_URL`: Deployed HTTPS Render service URL (no trailing slash).
  - `VITE_API_PREFIX=/api/v1`
- Build commands:
  ```bash
  cd frontend
  npm ci
  npm run build
  ```
- Serve `frontend/dist/` over HTTPS with SPA fallback (`/* -> /index.html` HTTP `200`, `robots.txt` and `favicon.svg` served directly) and security headers (`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(self), camera=(), microphone=()`).

## 6. Clean Production Catalog Export Procedure (Sanitized Dump)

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
4. **Restore into Aiven `defaultdb` & seed a fresh production administrator**:
   - Confirm `pg_trgm`, `unaccent`, and Alembic revision `0004_drop_redundant_indexes` are present in Aiven `defaultdb`.
   - Restore data-only or clean tables into Aiven `defaultdb` with `--no-owner --no-privileges`, confirm `255,125` medicines, then remove `/tmp/davadisha_prod_clean.dump`.
   - Seed fresh production admin credentials directly via a one-off production runtime command using strong production `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables (never reusing local/QA passwords).

## 7. Catalog Data Ingestion & Licensing Verification

- Initial ingestion script (`data/scripts/ingest_real_data.py`): run `.venv/bin/python ../data/scripts/ingest_real_data.py` from `backend/`.
- **Dataset Attribution & Licensing Summary** (verbatim MIT notice and full rights analysis in `data/README.md`):
  - `data/raw/janaushadhi_pmbi.csv` & `janaushadhi_full.csv`: PMBJP / PMBI public rate card data (`verified` status, `Public Government Rate Card (PMBI)`); GitHub mirror `GamerxD01/Dawa-Daam` is Apache-2.0 licensed.
  - `data/raw/indian_medicine_data.csv`: Packaged via `junioralive/Indian-Medicine-Dataset` under the **MIT License** (`Copyright (c) 2024 JuniorAlive`), imported with `unverified` status (`Indian Medicine Catalog (1mg public dataset)`).
  - **Unresolved third-party redistribution rights**: Do not assume non-commercial or portfolio use confers upstream platform (`1mg`) or manufacturer redistribution permissions; preserve attribution and consult upstream terms or migrate to authorized commercial/public feeds before public commercial deployment.
