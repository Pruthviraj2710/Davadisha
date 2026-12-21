# DavaDisha PostgreSQL Database Schema

This document describes the normalized PostgreSQL schema for **DavaDisha (Affordable Medicine Discovery)**, including entity relationships, indexes, duplicate-prevention constraints, and initialization/migration commands.

> [!IMPORTANT]
> DavaDisha stores **only real imported medicine records** (PMBI Jan Aushadhi Rate Card and public Indian Medicine Catalog) and never generates synthetic or mock records in the database.

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    manufacturers ||--o{ medicines : manufactures
    medicines ||--o{ medicine_ingredients : contains
    ingredients ||--o{ medicine_ingredients : "present in"
    medicines ||--o{ medicine_prices : "priced at"
    medicines ||--o{ medicine_sources : "sourced from"
    data_import_batches ||--o{ medicine_sources : imports
    users ||--o{ search_history : performs
    users ||--o{ audit_logs : records
    users ||--o{ data_import_batches : triggers

    manufacturers {
        bigint id PK
        varchar(255) name
        varchar(255) normalized_name UK
        varchar(100) country
        timestamptz created_at
        timestamptz updated_at
    }

    ingredients {
        bigint id PK
        varchar(255) ingredient_name
        varchar(255) normalized_name UK
        varchar(255) therapeutic_class
        text description
        timestamptz created_at
        timestamptz updated_at
    }

    medicines {
        bigint id PK
        varchar(350) brand_name
        varchar(350) normalized_brand_name
        varchar(400) slug UK
        varchar(32) category
        varchar(64) jan_aushadhi_code UK
        bigint manufacturer_id FK
        varchar(100) dosage_form
        varchar(255) strength
        varchar(100) route
        numeric(12_3) pack_size
        varchar(64) pack_unit
        varchar(200) pack_label
        varchar(64) composition_hash
        varchar(64) import_fingerprint UK
        boolean is_discontinued
        tsvector search_vector
        timestamptz created_at
        timestamptz updated_at
    }

    medicine_ingredients {
        bigint id PK
        bigint medicine_id FK
        bigint ingredient_id FK
        numeric(14_4) ingredient_strength
        varchar(32) strength_unit
        varchar(120) raw_strength_text
        int display_order
        timestamptz created_at
        timestamptz updated_at
    }

    medicine_prices {
        bigint id PK
        bigint medicine_id FK
        numeric(12_2) mrp
        numeric(12_2) selling_price
        numeric(14_4) price_per_unit
        varchar(8) currency
        varchar(200) source
        varchar(500) source_url
        varchar(500) source_reference
        boolean verified
        varchar(32) verification_status
        boolean is_current
        timestamptz last_updated
        timestamptz created_at
    }

    medicine_sources {
        bigint id PK
        bigint medicine_id FK
        varchar(200) source_name
        varchar(500) source_url
        varchar(200) licence
        varchar(120) source_record_id
        bigint import_batch_id FK
        timestamptz imported_at
        timestamptz created_at
        timestamptz updated_at
    }

    users {
        bigint id PK
        varchar(200) name
        varchar(255) email UK
        varchar(255) password_hash
        varchar(32) role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    search_history {
        bigint id PK
        bigint user_id FK
        varchar(500) search_query
        varchar(500) normalized_query
        int result_count
        timestamptz created_at
    }

    audit_logs {
        bigint id PK
        bigint user_id FK
        varchar(64) entity_type
        bigint entity_id
        varchar(64) action
        jsonb changes_payload
        timestamptz created_at
    }

    data_import_batches {
        bigint id PK
        varchar(200) source_name
        varchar(300) file_name
        int records_total
        int records_inserted
        int records_skipped
        varchar(32) status
        bigint imported_by FK
        timestamptz imported_at
    }
```

---

## Core Design Guarantees

### 1. Combination Medicine Support
- Every medicine in `medicines` links to one or more rows in `ingredients` through `medicine_ingredients`.
- `medicine_ingredients` enforces `UNIQUE (medicine_id, ingredient_id)` (`uq_medicine_ingredient`) and stores `ingredient_strength` (`NUMERIC(14,4)`), `strength_unit`, `raw_strength_text`, and `display_order`.
- `medicines.strength` stores the formatted single or multi-ingredient strength summary (e.g., `500mg + 125mg`), while `medicines.composition_hash` stores a deterministic SHA-256 hash over `(dosage_form, route, sorted[(ingredient_id, normalized_strength, normalized_unit)])` for exact generic equivalence matching.

### 2. Duplicate Import Prevention
- `medicines.import_fingerprint` (`CHAR/VARCHAR(64)`, `UNIQUE`) stores a deterministic SHA-256 fingerprint derived from:
  - `jan_aushadhi_code` for PMBI Jan Aushadhi records (alongside `UNIQUE (jan_aushadhi_code)`).
  - `(category, normalized_brand_name, manufacturer.normalized_name, dosage_form, pack_label, composition_hash)` for branded/generic catalog records.
- `medicines.slug` is enforced `UNIQUE` (`ix_medicines_slug`).
- `manufacturers.normalized_name` and `ingredients.normalized_name` are enforced `UNIQUE`.
- `medicine_sources` enforces `UNIQUE (medicine_id, source_name)` (`uq_medicine_sources_medicine_source`).
- `medicine_prices` enforces a partial unique index `uq_medicine_prices_current_per_medicine` on `(medicine_id) WHERE is_current = true`.

### 3. Decimal Precision & Pricing Provenance
- `medicine_prices.mrp` and `medicine_prices.selling_price` use `NUMERIC(12, 2)` (never floating-point).
- `medicine_prices.price_per_unit` uses `NUMERIC(14, 4)` (and `medicines.pack_size` uses `NUMERIC(12, 3)`).
- Non-negative `CHECK` constraints protect `mrp`, `selling_price`, and `price_per_unit`.
- Provenance is tracked via `source`, `source_url`, `source_reference`, `verified`, `verification_status`, and `medicine_sources` (`source_name`, `source_url`, `licence`, `imported_at`).

### 4. Search & Fuzzy Matching Indexes
- PostgreSQL extensions `pg_trgm` and `unaccent` (initialized in [01_extensions.sql](file:///Users/pruthviraj/Desktop/davadisha/database/init/01_extensions.sql) and Alembic `0001_initial_schema`).
- `medicines`: B-tree indexes on `brand_name`, `normalized_brand_name`, `slug`, `manufacturer_id`, `composition_hash`, `category`; GIN trigram indexes on `brand_name` and `normalized_brand_name`; GIN full-text index on `search_vector` (`tsvector`).
- `ingredients`: B-tree indexes on `ingredient_name` and `normalized_name`; GIN trigram indexes on `ingredient_name` and `normalized_name`.
- `search_history`: B-tree indexes on `user_id`, `search_query`, `normalized_query`, and `created_at`.

---

## Database Initialization & Migration Commands

### 1. Create Database & Enable Extensions
```bash
createdb davadisha
psql -d davadisha -f database/init/01_extensions.sql
```

### 2. Configure Environment
Copy `.env.example` to `backend/.env` and set `DATABASE_URL`:
```bash
cp .env.example backend/.env
```

### 3. Run Alembic Migrations
From `backend/`:
```bash
# Apply all migrations
.venv/bin/alembic upgrade head

# Check current migration revision
.venv/bin/alembic current

# View migration history
.venv/bin/alembic history

# Roll back one revision (if needed)
.venv/bin/alembic downgrade -1
```

### 4. Create a New Migration After Model Changes
From `backend/`:
```bash
.venv/bin/alembic revision --autogenerate -m "describe_change"
```

### 5. Ingest Real Datasets (No Mock Records)
From `backend/`:
```bash
.venv/bin/python ../data/scripts/ingest_real_data.py
```

### 6. Run Schema & Normalization Tests
From `backend/`:
```bash
.venv/bin/pytest -v
```
