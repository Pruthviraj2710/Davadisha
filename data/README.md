# Real Medicine Data Sources

DavaDisha uses **only real imported medicine records** and never generates synthetic or random medicine prices, manufacturers, or compositions.

## Source Files (`data/raw/`)

1. **`janaushadhi_pmbi.csv` & `janaushadhi_full.csv`**
   - **Source**: Pradhan Mantri Bhartiya Janaushadhi Pariyojana (PMBJP) / Pharmaceuticals & Medical Devices Bureau of India (PMBI) public product basket (mirrored via `GamerxD01/Dawa-Daam`).
   - **Fields**: PMBI Drug Code (`ja_code`), generic product name, active ingredient composition, dosage form, pack quantity, and official MRP (INR).
   - **Verification status on import**: `verified` (`PMBI Jan Aushadhi Rate Card`).
   - **Missing manufacturer**: Preserved as `NULL` in PostgreSQL and rendered as `"Data unavailable"` in the UI.

2. **`indian_medicine_data.csv`**
   - **Source**: Public Indian Medicine Dataset (`junioralive/Indian-Medicine-Dataset`).
   - **Fields**: Brand name, MRP (INR), discontinued flag, manufacturer name, pack size label, and primary/secondary active compositions.
   - **Verification status on import**: `unverified` (`Indian Medicine Catalog (1mg public dataset)`) until reviewed/verified in the Admin Dashboard.

## Ingestion Script

Run from `backend/`:

```bash
.venv/bin/python ../data/scripts/ingest_real_data.py
```
