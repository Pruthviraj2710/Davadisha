# DavaDisha

Affordable medicine discovery, exact-composition comparison, and prescription OCR platform for Indian healthcare users.

**Repository**: https://github.com/Pruthviraj2710/Davadisha

---

## Problem Statement & Overview

Retail medicine prices in India often vary significantly between heavily marketed branded formulations and generic or Pradhan Mantri Bhartiya Janaushadhi Pariyojana (PMBJP / PMBI) equivalents containing identical active pharmaceutical ingredients (APIs). Comparing products by brand name or naive text matching introduces clinical risk: differences in salt strength, combination ratios, dosage form, release profile (for example, `Tablet` vs. `Tablet SR`), or administration route make products non-equivalent.

**DavaDisha** addresses this with a deterministic, PostgreSQL-backed pipeline that separates **clinical composition equivalence** from **price normalization**:

- Matching relies on normalized active ingredients, numeric strengths, units, dosage forms, release profiles, and routes rather than price ranking or LLM guesswork.
- Branded catalog prices (`indian_medicine_data.csv`) remain explicitly labeled `unverified` unless reviewed by an administrator, while official Jan Aushadhi rate-card records carry `verified` provenance.
- Single-ingredient and combination medicines are compared strictly by normalized unit cost (`price / pack_size`) scaled to the reference product's pack quantity, with clear warnings wherever clinical review is required.

---

## Implemented Features

- **Medicine Search, Autocomplete & Typo Tolerance**: Prefix, exact, substring, PostgreSQL full-text search (`tsvector` + GIN), and trigram (`pg_trgm`) suggestions capped at 8 items, plus `"Did you mean?"` spelling hints that preserve numeric strength, unit, and release-form qualifiers.
- **Exact-Composition Equivalence & Price Comparison**: Deterministic `composition_hash` grouping and PostgreSQL CTE consolidation separating `EXACT_COMPOSITION_MATCH`, `DIFFERENT_FORMULATION_OR_STRENGTH`, and `THERAPEUTIC_ALTERNATIVE` candidates, prioritizing verified Jan Aushadhi options and supporting paginated loading.
- **Prescription OCR & Manual Review**: In-memory Tesseract OCR (`--psm 6`) and PyMuPDF PDF rendering supporting `PNG`, `JPG`, `WEBP`, `TIFF`, `BMP`, and `PDF` uploads up to 10 MiB / 10 pages / 25 MP, with per-line OCR confidence reporting and editable medicine extraction before catalog matching.
- **Nearby Pharmacy & Jan Aushadhi Kendra Finder**: Manual city, locality, and PIN code lookup paired with consent-based ephemeral browser geolocation (never stored in `localStorage`, `sessionStorage`, or the database), encoded Google Maps queries, and direct links to the official PMBI Kendra locator.
- **Government Healthcare Schemes Reference**: Dedicated editorial guidance for PMBJP and Ayushman Bharat PM-JAY (`janaushadhi.gov.in`, `nha.gov.in`, `beneficiary.nha.gov.in`, official helplines), plus contextual Jan Aushadhi notices on comparison views.
- **Unified Authentication, Savings Dashboard & Admin Workspace**: Email/password registration (`role="user"` enforced server-side) and JWT login via `bcrypt`, personal user-scoped saved comparisons and monthly savings visualizations, and an RBAC-protected `/admin` dashboard supporting catalog CRUD, explicit price verification workflows, CSV dataset imports, and audit trails.
- **Multilingual UI & Frontend Optimization**: Full English, Hindi (`hi`), and Marathi (`mr`) UI parity (`834` translation keys per locale) with dynamically loaded Hindi/Marathi chunks, route-level `React.lazy` code splitting, mobile-first responsive layouts (`320px`–`1440px`), and dynamic SEO/robots metadata.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, TypeScript, Vite 6, React Router 7, Tailwind CSS, Lucide Icons |
| **Backend** | Python 3.13, FastAPI `0.168.4`, Starlette `1.11.2`, Uvicorn `0.34.0`, Pydantic `2.14.4` |
| **Database & ORM** | PostgreSQL (`pg_trgm`, `unaccent`), SQLAlchemy `2.0.36`, `psycopg 3.2.3`, Alembic `1.14.0` |
| **OCR & Imaging** | Tesseract OCR (`pytesseract 0.3.13`), PyMuPDF `2.2`, Pillow `13.0.0` |
| **Security & Auth** | `PyJWT 2.15.1`, `bcrypt 4.2.1`, custom in-memory IP sliding-window rate limiter |
| **Deployment Targets** | Vercel (React SPA), Render Free Docker Web Service (`512 MB` RAM), Aiven PostgreSQL `18.7` |

---

## System Architecture

```mermaid
flowchart LR
    User["User Browser<br/>(Desktop / Mobile SPA)"]

    subgraph Frontend["Vercel Static Hosting"]
        SPA["React + Vite SPA<br/>Lazy Routes & Dynamic en/hi/mr i18n"]
    end

    subgraph Backend["Render Free Web Service (Docker, 512 MB RAM)"]
        Uvicorn["Uvicorn (1 Worker, Non-Root App User)<br/>--proxy-headers (Private/CGNAT CIDRs)"]
        API["FastAPI REST API<br/>Rate Limits, Security Headers, JWT/RBAC"]
        OCR["In-Memory OCR Pipeline<br/>PyMuPDF Stream + Tesseract (Concurrency = 1)"]
    end

    subgraph Data["Aiven Managed PostgreSQL 18.7 (TLS verify-full)"]
        DB[("defaultdb<br/>pg_trgm + unaccent + GIN FTS<br/>Pool: size=3, overflow=4")]
    end

    External["Official & Map Portals<br/>Google Maps Search · janaushadhi.gov.in · nha.gov.in"]

    User -->|HTTPS| SPA
    User -->|Direct / External Links| External
    SPA -->|HTTPS JSON / Multipart + Bearer JWT| Uvicorn
    Uvicorn --> API
    API -->|AnyIO Threadpool| OCR
    API -->|SQLAlchemy / psycopg + ca.pem| DB
```

---

## Database Schema & Storage Statistics

Normalized PostgreSQL schema documented in [docs/database-schema.md](docs/database-schema.md) across `11` tables (10 application tables plus `alembic_version`), governed by Alembic revisions `0001` through `0004_drop_redundant_indexes`:

- **Core catalog tables**: `medicines`, `ingredients`, `medicine_ingredients`, `manufacturers`, `medicine_prices`, `medicine_sources`
- **Operations & user tables**: `users`, `search_history`, `audit_logs`, `data_import_batches`

Verified record counts and storage measurements in the local optimized PostgreSQL database (`davadisha_optimized`):

| Metric | Verified Count / Size |
|---|---|
| `medicines` | `255,125` |
| `medicine_ingredients` mappings | `367,734` |
| `ingredients` | `1,801` |
| `manufacturers` | `7,648` |
| `medicine_prices` | `255,125` |
| `medicine_sources` | `255,125` |
| Local database size (`davadisha` baseline -> `davadisha_optimized`) | `983 MB` -> `394 MB` |

---

## Search, Matching & Prescription OCR Workflows

### Medicine Search & Composition Matching

1. **Autocomplete (`/api/v1/medicines/suggestions`)**: Parses query constraints (`STRENGTH_WITH_UNIT_RE`, dosage/release qualifiers) so matching prioritizes exact brand/code -> prefix -> substring -> indexed full-text/trigram hits while ensuring spelling corrections (`did_you_mean`) never silently drop dosages or release modifiers.
2. **Full Search (`/api/v1/medicines/search`)**: Combines normalized substring filters, exact PMBI `jan_aushadhi_code` lookup, and `plainto_tsquery('english', ...)` against `medicines.search_vector`, ranking exact matches ahead of prefixes and discontinued flags.
3. **Comparison CTE Pipeline (`backend/app/services/medicine_matcher.py`)**: Uses a single consolidated SQL CTE to select ranked candidates for exact matches (using indexed `composition_hash` where complete, or ingredient-level verification), different formulation/strength items, and therapeutic alternatives via `ingredients.therapeutic_class` / `FALLBACK_THERAPEUTIC_CLASS_MAP`, then fetches current prices only for selected candidate IDs.
4. **Unit Price Comparison (`backend/app/services/price_comparator.py`)**: Converts compatible pack units (`tablet`, `capsule`, `ml`/`l`, `g`/`kg`, etc.), validates `pack_size > 0` and non-negative prices with `Decimal` precision, ranks exact matches by category (`jan_aushadhi`, `generic`, `branded`), verified price status, and comparable cost, and excludes incomplete records rather than fabricating savings.

### Prescription OCR Workflow & Handwriting Limitations

1. **Upload & Validation (`POST /api/v1/prescriptions/upload`)**: Streams request payloads up to `MAX_OCR_IMAGE_BYTES` (`10 MiB`), validates filename extension, content type, image headers (`Pillow` `verify()`/`load()`), `%PDF-` signature, `MAX_PDF_PAGES=10`, and `MAX_OCR_IMAGE_PIXELS=25_000_000` before OCR runs. No uploaded image, PDF, or extracted raw text is saved to disk or persisted in PostgreSQL.
2. **Memory-Bounded Processing**: Runs inside AnyIO's worker threadpool guarded by `_ocr_semaphore` (`OCR_MAX_CONCURRENT_JOBS=1`, 15-second timeout -> HTTP `503`), rendering multi-page PDFs sequentially one page at a time (`_ocr_pdf_stream`) and applying grayscale/autocontrast/sharpen preprocessing before Tesseract `--psm 6`.
3. **Candidate Extraction & Manual Confirmation (`POST /api/v1/prescriptions/match`)**: Filters non-medicine headers (`Dr.`, `Patient`, `Age`, vitals), strips dosage instructions (`1-0-1`, `OD`, `BD`, duration phrases), flags matches below `OCR_CONFIDENCE_THRESHOLD=65.0` or multi-brand hits as `needs_review`, and lets users edit candidate names before comparing.
4. **Handwriting Limitations**: Tesseract `--psm 6` with `tesseract-ocr-eng` is designed for printed or clearly typed prescriptions. Cursive/handwritten clinical prescriptions, skewed low-contrast smartphone photos, smudges, or faded ink frequently yield low confidence scores or missed lines; users are expected to verify or manually re-enter medicine names before acting on results.

---

## Authentication & Admin Dashboard

- **Password & Token Security (`backend/app/core/security.py`)**: Passwords are hashed with `bcrypt` (`rounds=12`, rejecting inputs >72 UTF-8 bytes). JWTs are signed using `HS256` with startup validation rejecting short (<32-byte) or placeholder `JWT_SECRET_KEY` values, and require `sub`, `exp`, `iat`, and `role` claims matched against active database state (`is_active`, `role`, `email`) on every protected request.
- **Role Enforcement & Isolation**: Public signup (`POST /api/v1/auth/register`) forbids extra fields (`ConfigDict(extra="forbid")`) and hardcodes `role="user"`. Personal savings endpoints (`/api/v1/savings/*`) require an authenticated user and filter strictly by `AuditLog.user_id == current_user.id` (excluding legacy anonymous records). Admin endpoints (`/api/v1/admin/*`) enforce `require_admin_user`.
- **Client Token Handling & Abuse Controls**: The frontend stores JWTs in browser `sessionStorage` (`AuthContext.tsx`). Backend IP rate limiters ([backend/app/core/rate_limit.py](backend/app/core/rate_limit.py)) throttle login attempts, failed credentials per `(IP, email)`, registrations, OCR uploads, and OCR rematches, returning HTTP `429` with `Retry-After`.
- **Admin Capabilities (`/admin`)**: Real-time catalog counts and data-quality queues (missing composition, unverified prices, missing pack info, missing price), searchable catalog pagination, validated medicine creation/editing, explicit price verification confirmation dialogs, PMBI/Indian Medicine CSV upload with `import_fingerprint` deduplication, and audit log tracking.

---

## API Overview

Base prefix: `/api/v1` (plus `/health` for root probes). Interactive `/docs`, `/redoc`, and `/openapi.json` are enabled only when `DEBUG=true`.

| Domain | Method & Endpoint | Access | Purpose |
|---|---|---|---|
| Health | `GET /health`, `GET /api/v1/health` | Public | Verify API readiness and live PostgreSQL `SELECT 1` connectivity |
| Auth | `POST /api/v1/auth/register`, `POST /api/v1/auth/login` | Public (Rate-limited) | User registration (`role="user"`) and user/admin JWT login |
| Auth | `GET /api/v1/auth/me` | Bearer JWT | Fetch authenticated user profile and role |
| Medicines | `GET /api/v1/medicines/categories` | Public | Catalog counts for key active-ingredient categories |
| Medicines | `GET /api/v1/medicines/suggestions` | Public | Up to 8 ranked autocomplete items + `"Did you mean?"` hints |
| Medicines | `GET /api/v1/medicines/search` | Public | Paginated full-text, prefix, category, and dosage-form search |
| Medicines | `GET /api/v1/medicines/{medicine_id}` | Public | Full medicine profile, composition, prices, and source provenance |
| Medicines | `GET /api/v1/medicines/{medicine_id}/alternatives` | Public | Exact equivalents, unit-price savings, and non-exact/therapeutic groups |
| Prescriptions | `POST /api/v1/prescriptions/upload` | Public (Rate-limited) | In-memory OCR extraction and catalog matching (`PNG`/`JPG`/`WEBP`/`TIFF`/`BMP`/`PDF`) |
| Prescriptions | `POST /api/v1/prescriptions/match` | Public (Rate-limited) | Re-match user-edited medicine names against PostgreSQL |
| Savings | `GET /api/v1/savings/dashboard` | Bearer JWT | Authenticated user's savings totals, monthly breakdown, and filtered history |
| Savings | `POST /api/v1/savings/comparisons` | Bearer JWT | Persist an explicit comparison snapshot scoped to `current_user.id` |
| Admin | `GET /api/v1/admin/overview` | Admin JWT | Catalog totals, data-quality queue counts, recent imports, and audit logs |
| Admin | `GET /api/v1/admin/medicines`, `GET .../medicines/{id}` | Admin JWT | Searchable admin catalog & quality-queue filtering |
| Admin | `POST /api/v1/admin/medicines`, `PATCH .../medicines/{id}` | Admin JWT | Create or update medicines, recompute `composition_hash`, record audit logs |
| Admin | `PUT /api/v1/admin/medicines/{id}/price` | Admin JWT | Record verified/unverified prices with source metadata |
| Admin | `GET /api/v1/admin/imports`, `POST /api/v1/admin/imports` | Admin JWT | View import batches or upload validated PMBI / Indian catalog CSVs |

---

## Local Installation & Testing

### Prerequisites
- Python 3.13+
- Node.js 20+ and npm
- PostgreSQL 15+ (tested locally with PostgreSQL and Aiven PostgreSQL 18.7)
- Tesseract OCR CLI (`tesseract` + English language data, e.g., `brew install tesseract` on macOS or `apt-get install tesseract-ocr tesseract-ocr-eng` on Debian/Ubuntu)

### 1. Database Setup & Migrations

```bash
createdb davadisha
psql -d davadisha -f database/init/01_extensions.sql
cp .env.example backend/.env
# Edit backend/.env with your PostgreSQL DATABASE_URL, a >=32-byte JWT_SECRET_KEY, and ADMIN_PASSWORD
```

### 2. Backend Environment, Migration & Data Ingestion

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/alembic upgrade head

# Optional: ingest the bundled real CSV catalogs (255,125 total rows + search vectors)
.venv/bin/python ../data/scripts/ingest_real_data.py

# Start backend dev server
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Frontend Setup

```bash
cd frontend
cp .env.example .env
npm ci
npm run dev
```

Default local URLs:
- Frontend UI: `http://127.0.0.1:5173`
- Backend API: `http://127.0.0.1:8000/api/v1`

### 4. Verification Commands

```bash
# Backend regression suite (46 tests passing against populated local PostgreSQL)
cd backend && .venv/bin/pytest -v

# Frontend TypeScript check & production bundle
cd frontend && npm run typecheck && npm run build
```

---

## Resumable Batch Ingestion & Storage Optimization

- **Idempotent Batched CSV Ingestion ([ingest_real_data.py](data/scripts/ingest_real_data.py) & [import_service.py](backend/app/services/import_service.py))**: Inserts catalog records in batches of `2,000` rows, pre-warms manufacturers and normalized ingredients, generates deterministic SHA-256 `import_fingerprint` keys (alongside `UNIQUE (jan_aushadhi_code)` and `UNIQUE (slug)`), and pre-loads existing fingerprints so interrupted or repeated runs skip already-imported records cleanly without creating duplicates, followed by a single batch update of `medicines.search_vector`.
- **PostgreSQL Storage Optimization (983 MB -> 394 MB)**: After validating schema integrity and query execution plans on a restored clone (`davadisha_optimized`), Alembic migrations `0003_cleanup_constraints` and `0004_drop_redundant_indexes` removed duplicate unique constraints and 12 proven unused non-unique indexes while preserving unique constraints, foreign keys, GIN full-text search, and required trigram indexes—keeping all `255,125` medicines under `500 MB` for free-tier cloud databases.

---

## Deployment Architecture (Vercel, Render & Aiven)

Production hosting configuration is prepared in the repository; live environment URLs are configured per deployment target:

- **Frontend (Vercel Static SPA — [frontend/vercel.json](frontend/vercel.json))**: Builds `frontend/dist/` via `npm ci && npm run build` with `VITE_API_BASE_URL` pointing to the Render API origin and rewrite rules routing non-asset paths to `/index.html`.
- **Backend (Render Free 512 MB Docker Web Service — [backend/Dockerfile](backend/Dockerfile) & [backend/.dockerignore](backend/.dockerignore))**: Python `3.13.7-slim-bookworm` container installing `tesseract-ocr` + `tesseract-ocr-eng` and runtime-only `backend/requirements.txt`, running as non-root `appuser` with one Uvicorn worker on `0.0.0.0:${PORT:-10000}`, `--proxy-headers`, and private/CGNAT `--forwarded-allow-ips` defaults.
- **Database (Aiven Free PostgreSQL 18.7, 1 GB Storage, 20-Connection Cap)**: Uses `sslmode=verify-full&sslrootcert=/etc/secrets/ca.pem` via Render Secret Files and conservative SQLAlchemy pool defaults (`DB_POOL_SIZE=3`, `DB_MAX_OVERFLOW=4`, max 7 connections per worker) so rolling deploys remain within Aiven's 20-connection limit.

For exact Render Dashboard settings, secret-file instructions, sanitized catalog export commands (`davadisha_optimized` excluding development users/logs), and troubleshooting, see [docs/deployment.md](docs/deployment.md).

---

## Dataset Attribution, Rights & Project Limitations

### Dataset Attribution & Licensing ([data/README.md](data/README.md))
- **Jan Aushadhi Rate Card (`data/raw/janaushadhi_pmbi.csv`, `janaushadhi_full.csv`)**: PMBJP / PMBI public product basket mirrored via [`GamerxD01/Dawa-Daam`](https://github.com/GamerxD01/Dawa-Daam) (Apache License 2.0), attributed as `PMBI Jan Aushadhi Rate Card` (`Public Government Rate Card (PMBI)`).
- **Indian Medicine Catalog (`data/raw/indian_medicine_data.csv`)**: Sourced from [`junioralive/Indian-Medicine-Dataset`](https://github.com/junioralive/Indian-Medicine-Dataset) (`Copyright (c) 2024 JuniorAlive`, MIT License). **Unresolved third-party rights notice**: The MIT license from the dataset compiler covers the packaged CSV repository only and does not verify or transfer upstream retail platform (`1mg`) database rights or pharmaceutical trademark redistribution rights, even for non-commercial or portfolio hosting; commercial distribution should obtain direct authorization or migrate to authorized manufacturer/NPPA/PMBI data feeds.

### Known Technical & Clinical Limitations
- **Clinical Disclaimer**: Exact active-composition equivalence does not guarantee bioequivalence, excipient tolerability, or therapeutic interchangeability for narrow-therapeutic-index drugs. Always consult a licensed doctor or pharmacist before substituting medicines.
- **Pharmacy & Scheme Data**: Maps links open external Google Maps queries and official Government portals; DavaDisha does not track real-time pharmacy inventory, store location history, collect Aadhaar details, or guarantee scheme eligibility or savings.
- **Runtime Operational Constraints**: In-memory per-IP rate limiting applies to a single Uvicorn worker; stateless JWT sessions (`JWT_EXPIRE_MINUTES=480`) remain valid until expiry, account deactivation, or signing-key rotation; `Pillow 13.0.0` carries an unpatched upstream advisory (`CVE-2026-137940`) in `PIL.ImageMath`, which `backend/app/services/prescription_ocr.py` does not import or invoke; Docker builds could not run locally because the `docker` CLI is not installed on the local development host.

---

## Screenshots

No UI screenshots are currently committed to the repository (`frontend/public/favicon.svg` is the only image asset tracked). Interactive screens implemented across the SPA cover Home (`/`), Search & Autocomplete (`/search`), Medicine Details (`/medicines/:id`), Comparison Table (`/medicines/:id/compare`), Prescription OCR (`/prescription`), Nearby Pharmacies (`/pharmacies`), Government Schemes (`/schemes`), Savings Dashboard (`/savings`), Shared Auth (`/login`), and Admin Workspace (`/admin`).
