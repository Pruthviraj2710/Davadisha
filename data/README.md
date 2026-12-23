# Real Medicine Data Sources & Attribution

DavaDisha uses **only real imported medicine records** and never generates synthetic or random medicine prices, manufacturers, or compositions.

## Source Files (`data/raw/`)

1. **`janaushadhi_pmbi.csv` & `janaushadhi_full.csv`**
   - **Upstream Program / Source**: Pradhan Mantri Bhartiya Janaushadhi Pariyojana (PMBJP) / Pharmaceuticals & Medical Devices Bureau of India (PMBI) public product basket (`https://janaushadhi.gov.in/`).
   - **Repository Mirror**: Mirrored via [`GamerxD01/Dawa-Daam`](https://github.com/GamerxD01/Dawa-Daam) (repository licensed under Apache License 2.0).
   - **Fields**: PMBI Drug Code (`ja_code`), generic product name, active ingredient composition, dosage form, pack quantity, and official MRP (INR).
   - **Verification & DB Attribution**: Imported with `verified` pricing status (`source_name = "PMBI Jan Aushadhi Rate Card"`, `licence = "Public Government Rate Card (PMBI)"` in `medicine_sources`).
   - **Missing manufacturer**: Preserved as `NULL` in PostgreSQL and rendered as `"Data unavailable"` in the UI.

2. **`indian_medicine_data.csv`**
   - **Repository Source**: [`junioralive/Indian-Medicine-Dataset`](https://github.com/junioralive/Indian-Medicine-Dataset) (`https://github.com/junioralive/Indian-Medicine-Dataset/blob/main/DATA/indian_medicine_data.csv`).
   - **Upstream Repository License**: MIT License (`https://github.com/junioralive/Indian-Medicine-Dataset/blob/main/LICENSE`).
   - **Fields**: Brand name, MRP (INR), discontinued flag, manufacturer name, pack size label, and primary/secondary active compositions.
   - **Verification & DB Attribution**: Imported with `unverified` pricing status (`source_name = "Indian Medicine Catalog (1mg public dataset)"`, `source_url = "https://github.com/junioralive/Indian-Medicine-Dataset"`, `licence = NULL` unless specified during import) until reviewed/verified in the Admin Dashboard.

### Original MIT License Notice (`junioralive/Indian-Medicine-Dataset`)

Preserved verbatim from `https://github.com/junioralive/Indian-Medicine-Dataset/blob/main/LICENSE`:

```text
MIT License

Copyright (c) 2024 JuniorAlive

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Licensing Scope & Unresolved Third-Party Rights

- **What the MIT license covers**: The MIT license above is granted by the GitHub repository maintainer (`Copyright (c) 2024 JuniorAlive`) for the repository compilation and packaged dataset files (`indian_medicine_data.csv`). Preserving this copyright notice and permission text fulfills the maintainer's MIT redistribution condition.
- **Unresolved third-party underlying rights (explicit notice)**:
  - **Do not assume non-commercial or portfolio use grants permission**: Even for a free or non-commercial public portfolio project, an MIT license granted by a secondary dataset compiler does **not** verify or transfer underlying database rights, platform terms-of-service permissions, or commercial/public redistribution authorization from the upstream catalog source (`1mg`) or individual pharmaceutical manufacturers.
  - **Brand trademarks & pricing drift**: Medicine brand names and manufacturer names remain trademarks of their respective holders. Pricing records imported from `indian_medicine_data.csv` carry `unverified` verification status by default because static catalog snapshots are not live pharmacy quotes.
  - **Required action before broad public or commercial distribution**: Obtain direct redistribution authorization or migrate branded retail pricing to authorized distributor/manufacturer/NPPA/PMBI datasets. The PMBI Jan Aushadhi product basket (`janaushadhi_pmbi.csv`, `janaushadhi_full.csv`) is public Government of India rate-card data mirrored under `GamerxD01/Dawa-Daam` (Apache License 2.0).

## Ingestion Script

Run from `backend/`:

```bash
.venv/bin/python ../data/scripts/ingest_real_data.py
```
