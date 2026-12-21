from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Iterable

from sqlalchemy import insert, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import (
    DataImportBatch,
    Ingredient,
    Manufacturer,
    Medicine,
    MedicineIngredient,
    MedicinePrice,
    MedicineSource,
)
from app.utils.normalization import (
    compute_composition_hash,
    compute_import_fingerprint,
    format_medicine_strength,
    infer_route_from_dosage_form,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_text,
    parse_composition_segment,
    parse_pack_size_label,
    parse_strength_text,
    slugify_medicine_name,
)

GENERIC_MANUFACTURER_HINTS = (
    "zeelab",
    "genericart",
    "davaindia",
    "dava india",
    "janaushadhi",
    "bppi",
    "pmbi",
    "stayhappi",
    "medkart",
)


@dataclass
class ImportStats:
    total: int = 0
    inserted: int = 0
    skipped: int = 0


def _to_decimal(val: str | None) -> Decimal | None:
    if not val:
        return None
    cleaned = val.strip().replace(",", "")
    if not cleaned:
        return None
    try:
        d = Decimal(cleaned)
        return d if d >= 0 else None
    except InvalidOperation:
        return None


def _compute_unit_price(mrp: Decimal | None, pack_size: Decimal | None) -> Decimal | None:
    if mrp is None or pack_size is None or pack_size <= 0:
        return None
    return (mrp / pack_size).quantize(Decimal("0.0001"))


def _detect_pmbi_dosage_form(name: str, form: str, comp_raw: str) -> str | None:
    name_low = name.lower()
    form_low = form.lower().strip()
    comp_low = comp_raw.lower()

    if "tablet" in form_low:
        if "sustained release" in name_low or " sr " in name_low:
            return "Tablet SR"
        if "extended release" in name_low or " er " in name_low:
            return "Tablet ER"
        if "prolonged release" in name_low or " pr " in name_low:
            return "Tablet PR"
        if "controlled release" in name_low or " cr " in name_low:
            return "Tablet CR"
        if "gastro-resistant" in name_low or "gastro resistant" in name_low or "enteric" in name_low or ":gr" in comp_low:
            return "Tablet EC"
        if "dispersible" in name_low or " dt" in name_low:
            return "Tablet DT"
        if "mouth dissolving" in name_low or "orodispersible" in name_low:
            return "Tablet MD"
        if "chewable" in name_low:
            return "Chewable Tablet"
        if ":mr" in comp_low:
            return "Tablet MR"
        return "Tablet"

    if "capsule" in form_low:
        if "sustained release" in name_low or " sr " in name_low:
            return "Capsule SR"
        if "extended release" in name_low or " er " in name_low:
            return "Capsule ER"
        if "prolonged release" in name_low or ":mr" in comp_low:
            return "Capsule MR"
        return "Capsule"

    return normalize_dosage_form(form)


def _infer_pmbi_pack_unit(dosage_form: str | None) -> str | None:
    if not dosage_form:
        return None
    df = dosage_form.lower()
    if "tablet" in df:
        return "tablets"
    if "capsule" in df:
        return "capsules"
    if any(k in df for k in ("syrup", "suspension", "solution", "drops", "injection")):
        return "ml"
    return "units"


def _classify_indian_medicine_category(brand_name: str, manufacturer_name: str, ingredient_names: list[str]) -> str:
    mfg_norm = normalize_text(manufacturer_name)
    if any(hint in mfg_norm for hint in GENERIC_MANUFACTURER_HINTS):
        return "generic"
    brand_norm = normalize_text(brand_name)
    for ing in ingredient_names:
        if ing and brand_norm.startswith(ing.split(" ")[0]):
            return "generic"
    return "branded"


def refresh_all_search_vectors(db: Session, chunk_size: int = 25000) -> None:
    """Populate PostgreSQL tsvector column across all medicines in bounded ID chunks."""
    min_max = db.execute(text("SELECT coalesce(min(id), 0), coalesce(max(id), 0) FROM medicines")).fetchone()
    if not min_max or min_max[1] == 0:
        return
    min_id, max_id = int(min_max[0]), int(min_max[1])
    for start_id in range(min_id, max_id + 1, chunk_size):
        end_id = start_id + chunk_size - 1
        db.execute(
            text(
                """
                UPDATE medicines m
                SET search_vector =
                    setweight(to_tsvector('english', coalesce(m.brand_name, '')), 'A') ||
                    setweight(to_tsvector('simple', coalesce(m.jan_aushadhi_code, '')), 'A') ||
                    setweight(to_tsvector('english', coalesce(ing.names, '')), 'A') ||
                    setweight(to_tsvector('english', coalesce(m.dosage_form, '')), 'C')
                FROM (
                    SELECT
                        mi.medicine_id,
                        string_agg(i.ingredient_name || ' ' || coalesce(mi.raw_strength_text, ''), ' ') AS names
                    FROM medicine_ingredients mi
                    JOIN ingredients i ON i.id = mi.ingredient_id
                    WHERE mi.medicine_id BETWEEN :start_id AND :end_id
                    GROUP BY mi.medicine_id
                ) ing
                WHERE m.id = ing.medicine_id
                """
            ),
            {"start_id": start_id, "end_id": end_id},
        )
        db.execute(
            text(
                """
                UPDATE medicines
                SET search_vector =
                    setweight(to_tsvector('english', coalesce(brand_name, '')), 'A') ||
                    setweight(to_tsvector('simple', coalesce(jan_aushadhi_code, '')), 'A')
                WHERE id BETWEEN :start_id AND :end_id AND search_vector IS NULL
                """
            ),
            {"start_id": start_id, "end_id": end_id},
        )
        db.commit()


def refresh_medicine_search_vector(db: Session, medicine_id: int) -> None:
    """Refresh tsvector for a single medicine after admin create/update."""
    db.execute(
        text(
            """
            UPDATE medicines m
            SET search_vector =
                setweight(to_tsvector('english', coalesce(m.brand_name, '')), 'A') ||
                setweight(to_tsvector('simple', coalesce(m.jan_aushadhi_code, '')), 'A') ||
                setweight(to_tsvector('english', coalesce((
                    SELECT string_agg(i.ingredient_name || ' ' || coalesce(mi.raw_strength_text, ''), ' ')
                    FROM medicine_ingredients mi
                    JOIN ingredients i ON i.id = mi.ingredient_id
                    WHERE mi.medicine_id = m.id
                ), '')), 'A') ||
                setweight(to_tsvector('english', coalesce(m.dosage_form, '')), 'C')
            WHERE m.id = :medicine_id
            """
        ),
        {"medicine_id": medicine_id},
    )


class RealDataImporter:
    """Imports real PMBJP Jan Aushadhi and Indian branded/generic medicine CSVs without fabricating data."""

    def __init__(self, db: Session):
        self.db = db
        self._mfg_cache: dict[str, int] = {
            row.normalized_name: row.id
            for row in db.execute(select(Manufacturer.id, Manufacturer.normalized_name))
        }
        self._ing_cache: dict[str, int] = {
            row.normalized_name: row.id
            for row in db.execute(select(Ingredient.id, Ingredient.normalized_name))
        }
        self._slug_cache: set[str] = {
            row[0] for row in db.execute(select(Medicine.slug))
        }
        self._fingerprint_cache: set[str] = {
            row[0] for row in db.execute(select(Medicine.import_fingerprint))
        }

    def _allocate_unique_slug(self, brand_name: str, suffix: str | None = None) -> str:
        candidate = slugify_medicine_name(brand_name, suffix)
        if candidate not in self._slug_cache:
            self._slug_cache.add(candidate)
            return candidate
        counter = 2
        while True:
            numbered = slugify_medicine_name(brand_name, f"{suffix}-{counter}" if suffix else str(counter))
            if numbered not in self._slug_cache:
                self._slug_cache.add(numbered)
                return numbered
            counter += 1

    def _get_or_create_manufacturer(self, name: str | None) -> tuple[int | None, str | None]:
        if not name or not name.strip():
            return None, None
        clean_name = " ".join(name.strip().split())
        norm = normalize_text(clean_name)
        if not norm:
            return None, None
        if norm in self._mfg_cache:
            return self._mfg_cache[norm], norm
        mfg = Manufacturer(name=clean_name, normalized_name=norm, country="India")
        self.db.add(mfg)
        self.db.flush()
        self._mfg_cache[norm] = mfg.id
        return mfg.id, norm

    def _get_or_create_ingredient(self, name: str) -> int:
        norm = normalize_ingredient_name(name)
        if not norm:
            norm = normalize_text(name)
        if norm in self._ing_cache:
            return self._ing_cache[norm]
        display = norm.title()
        ing = Ingredient(ingredient_name=display, normalized_name=norm)
        self.db.add(ing)
        self.db.flush()
        self._ing_cache[norm] = ing.id
        return ing.id

    def _prewarm_entities(
        self,
        mfg_names: Iterable[str | None],
        ing_names: Iterable[str],
    ) -> None:
        """Bulk-insert missing manufacturers and ingredients to minimize DB round-trips."""
        pending_mfgs: dict[str, str] = {}
        for mfg_raw in mfg_names:
            if mfg_raw and mfg_raw.strip():
                clean_mfg = " ".join(mfg_raw.strip().split())
                norm_mfg = normalize_text(clean_mfg)
                if norm_mfg and norm_mfg not in self._mfg_cache and norm_mfg not in pending_mfgs:
                    pending_mfgs[norm_mfg] = clean_mfg

        pending_ings: set[str] = set()
        for ing_raw in ing_names:
            norm_ing = normalize_ingredient_name(ing_raw) or normalize_text(ing_raw)
            if norm_ing and norm_ing not in self._ing_cache:
                pending_ings.add(norm_ing)

        mfg_items = [Manufacturer(name=name, normalized_name=norm, country="India") for norm, name in pending_mfgs.items()]
        for i in range(0, len(mfg_items), 1000):
            chunk = mfg_items[i : i + 1000]
            self.db.add_all(chunk)
            self.db.flush()
            for mfg in chunk:
                self._mfg_cache[mfg.normalized_name] = mfg.id

        ing_items = [Ingredient(ingredient_name=norm.title(), normalized_name=norm) for norm in sorted(pending_ings)]
        for i in range(0, len(ing_items), 1000):
            chunk = ing_items[i : i + 1000]
            self.db.add_all(chunk)
            self.db.flush()
            for ing in chunk:
                self._ing_cache[ing.normalized_name] = ing.id

        if mfg_items or ing_items:
            self.db.commit()

    def _flush_medicine_batch(self, pending_rows: list[dict], chunk_size: int = 1000) -> None:
        """Insert a batch of medicines with linked ingredients, prices, and sources."""
        if not pending_rows:
            return
        for start in range(0, len(pending_rows), chunk_size):
            chunk = pending_rows[start : start + chunk_size]
            med_payloads = [item["medicine"] for item in chunk]
            inserted_ids = list(
                self.db.execute(
                    insert(Medicine).values(med_payloads).returning(Medicine.id),
                ).scalars()
            )
            ing_payloads: list[dict] = []
            price_payloads: list[dict] = []
            source_payloads: list[dict] = []
            for med_id, item in zip(inserted_ids, chunk, strict=True):
                for ing_row in item["ingredients"]:
                    ing_row["medicine_id"] = med_id
                    ing_payloads.append(ing_row)
                item["price"]["medicine_id"] = med_id
                price_payloads.append(item["price"])
                item["source"]["medicine_id"] = med_id
                source_payloads.append(item["source"])

            if ing_payloads:
                self.db.execute(insert(MedicineIngredient).values(ing_payloads))
            if price_payloads:
                self.db.execute(insert(MedicinePrice).values(price_payloads))
            if source_payloads:
                self.db.execute(
                    pg_insert(MedicineSource)
                    .values(source_payloads)
                    .on_conflict_do_nothing(constraint="uq_medicine_sources_medicine_source"),
                )
        self.db.commit()

    def import_jan_aushadhi_csv(
        self,
        csv_path: Path,
        source_name: str = "PMBI Jan Aushadhi Rate Card",
        source_url: str | None = "https://janaushadhi.gov.in",
        licence: str | None = "Public Government Rate Card (PMBI)",
        imported_by: int | None = None,
    ) -> ImportStats:
        stats = ImportStats()
        existing_codes = {
            row[0]
            for row in self.db.execute(select(Medicine.jan_aushadhi_code).where(Medicine.jan_aushadhi_code.is_not(None)))
        }
        now = datetime.now(timezone.utc)

        raw_ings: list[str] = []
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            for row in csv.DictReader(handle):
                comp_raw = (row.get("composition") or "").strip()
                if comp_raw:
                    for part in comp_raw.split("|"):
                        pieces = [p.strip() for p in part.split(":") if p.strip()]
                        if pieces:
                            raw_ings.append(pieces[0])
        self._prewarm_entities([], raw_ings)

        batch = DataImportBatch(
            source_name=source_name,
            file_name=csv_path.name,
            records_total=0,
            records_inserted=0,
            records_skipped=0,
            status="running",
            imported_by=imported_by,
        )
        self.db.add(batch)
        self.db.commit()
        batch_id = batch.id

        pending_rows: list[dict] = []
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            for row in reader:
                stats.total += 1
                ja_code = (row.get("ja_code") or "").strip()
                name = " ".join((row.get("name") or "").split())
                comp_raw = (row.get("composition") or "").strip()
                form_raw = (row.get("form") or "").strip()
                pack_qty = _to_decimal(row.get("pack_qty"))
                mrp = _to_decimal(row.get("mrp_inr"))

                if not name or not ja_code:
                    stats.skipped += 1
                    continue
                if ja_code in existing_codes:
                    stats.skipped += 1
                    continue

                dosage_form = _detect_pmbi_dosage_form(name, form_raw, comp_raw)
                route = infer_route_from_dosage_form(dosage_form)
                pack_unit = _infer_pmbi_pack_unit(dosage_form)
                pack_label = f"{int(pack_qty) if pack_qty and pack_qty == int(pack_qty) else pack_qty} {pack_unit}" if pack_qty and pack_unit else None

                parsed_ingredients: list[tuple[int, Decimal | None, str | None, str | None]] = []
                seen_ing_ids: set[int] = set()
                if comp_raw:
                    for part in comp_raw.split("|"):
                        pieces = [p.strip() for p in part.split(":") if p.strip()]
                        if not pieces:
                            continue
                        ing_name = pieces[0]
                        raw_strength = pieces[1] if len(pieces) > 1 else None
                        ing_id = self._get_or_create_ingredient(ing_name)
                        if ing_id in seen_ing_ids:
                            continue
                        seen_ing_ids.add(ing_id)
                        s_val, s_unit = parse_strength_text(raw_strength)
                        parsed_ingredients.append((ing_id, s_val, s_unit, raw_strength))

                comp_hash = compute_composition_hash(
                    dosage_form,
                    route,
                    [(i_id, s_val, s_unit) for i_id, s_val, s_unit, _ in parsed_ingredients],
                )
                norm_brand = normalize_text(name)
                fingerprint = compute_import_fingerprint(
                    category="jan_aushadhi",
                    jan_aushadhi_code=ja_code,
                    normalized_brand_name=norm_brand,
                    manufacturer_normalized_name=None,
                    dosage_form=dosage_form,
                    pack_label=pack_label,
                    composition_hash=comp_hash,
                )
                if fingerprint in self._fingerprint_cache:
                    stats.skipped += 1
                    continue
                self._fingerprint_cache.add(fingerprint)
                existing_codes.add(ja_code)

                is_verified = mrp is not None
                pending_rows.append(
                    {
                        "medicine": {
                            "brand_name": name,
                            "normalized_brand_name": norm_brand,
                            "slug": self._allocate_unique_slug(name, ja_code),
                            "category": "jan_aushadhi",
                            "jan_aushadhi_code": ja_code,
                            "manufacturer_id": None,
                            "dosage_form": dosage_form,
                            "strength": format_medicine_strength(raw_s for _, _, _, raw_s in parsed_ingredients),
                            "route": route,
                            "pack_size": pack_qty,
                            "pack_unit": pack_unit,
                            "pack_label": pack_label,
                            "composition_hash": comp_hash,
                            "import_fingerprint": fingerprint,
                            "is_discontinued": False,
                        },
                        "ingredients": [
                            {
                                "ingredient_id": ing_id,
                                "ingredient_strength": s_val,
                                "strength_unit": s_unit,
                                "raw_strength_text": raw_s,
                                "display_order": idx,
                            }
                            for idx, (ing_id, s_val, s_unit, raw_s) in enumerate(parsed_ingredients, start=1)
                        ],
                        "price": {
                            "mrp": mrp,
                            "selling_price": mrp,
                            "price_per_unit": _compute_unit_price(mrp, pack_qty),
                            "currency": "INR",
                            "source": source_name,
                            "source_url": source_url,
                            "source_reference": f"PMBI Drug Code #{ja_code}",
                            "verified": is_verified,
                            "verification_status": "verified" if is_verified else "pending_review",
                            "is_current": True,
                            "last_updated": now,
                        },
                        "source": {
                            "source_name": source_name,
                            "source_url": source_url,
                            "licence": licence,
                            "source_record_id": ja_code,
                            "import_batch_id": batch_id,
                            "imported_at": now,
                        },
                    }
                )
                stats.inserted += 1

        self._flush_medicine_batch(pending_rows)
        batch_row = self.db.get(DataImportBatch, batch_id)
        if batch_row is not None:
            batch_row.records_total = stats.total
            batch_row.records_inserted = stats.inserted
            batch_row.records_skipped = stats.skipped
            batch_row.status = "completed"
            self.db.commit()
        return stats

    def _prewarm_indian_catalog_entities(self, csv_path: Path, limit: int | None = None) -> None:
        """Bulk-insert missing manufacturers and ingredients in batches to minimize DB round-trips."""
        mfg_names: list[str | None] = []
        ing_names: list[str] = []
        seen = 0
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            for row in csv.DictReader(handle):
                if limit is not None and seen >= limit:
                    break
                seen += 1
                mfg_names.append(row.get("manufacturer_name"))
                for col in ("short_composition1", "short_composition2"):
                    parsed = parse_composition_segment(row.get(col))
                    if parsed:
                        ing_names.append(parsed[0])
        self._prewarm_entities(mfg_names, ing_names)

    def import_indian_medicine_csv(
        self,
        csv_path: Path,
        source_name: str = "Indian Medicine Catalog (1mg public dataset)",
        source_url: str | None = "https://github.com/junioralive/Indian-Medicine-Dataset",
        licence: str | None = None,
        imported_by: int | None = None,
        limit: int | None = None,
        batch_size: int = 2000,
    ) -> ImportStats:
        stats = ImportStats()
        now = datetime.now(timezone.utc)
        self._prewarm_indian_catalog_entities(csv_path, limit=limit)
        batch = DataImportBatch(
            source_name=source_name,
            file_name=csv_path.name,
            records_total=0,
            records_inserted=0,
            records_skipped=0,
            status="running",
            imported_by=imported_by,
        )
        self.db.add(batch)
        self.db.commit()
        batch_id = batch.id

        pending_rows: list[dict] = []
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            for row in reader:
                if limit is not None and stats.total >= limit:
                    break
                stats.total += 1

                brand_name = " ".join((row.get("name") or "").split())
                if not brand_name:
                    stats.skipped += 1
                    continue

                pack_label = " ".join((row.get("pack_size_label") or "").split()) or None
                norm_brand = normalize_text(brand_name)

                mrp = _to_decimal(row.get("price(₹)") or row.get("mrp"))
                is_discontinued = (row.get("Is_discontinued") or "").strip().upper() == "TRUE"
                mfg_name = row.get("manufacturer_name")

                pack_size, pack_unit, dosage_form = parse_pack_size_label(pack_label)
                if not dosage_form:
                    dosage_form = normalize_dosage_form(brand_name)
                route = infer_route_from_dosage_form(dosage_form)

                mfg_id, mfg_norm = self._get_or_create_manufacturer(mfg_name)

                raw_segments = [
                    row.get("short_composition1"),
                    row.get("short_composition2"),
                ]
                parsed_ingredients: list[tuple[int, Decimal | None, str | None, str | None, str]] = []
                seen_ing_ids: set[int] = set()
                for seg in raw_segments:
                    parsed = parse_composition_segment(seg)
                    if not parsed:
                        continue
                    ing_raw_name, s_val, s_unit, raw_s = parsed
                    norm_ing = normalize_ingredient_name(ing_raw_name)
                    if not norm_ing:
                        continue
                    ing_id = self._get_or_create_ingredient(norm_ing)
                    if ing_id in seen_ing_ids:
                        continue
                    seen_ing_ids.add(ing_id)
                    parsed_ingredients.append((ing_id, s_val, s_unit, raw_s, norm_ing))

                comp_hash = compute_composition_hash(
                    dosage_form,
                    route,
                    [(i_id, s_val, s_unit) for i_id, s_val, s_unit, _, _ in parsed_ingredients],
                )
                category = _classify_indian_medicine_category(
                    brand_name,
                    mfg_name or "",
                    [item[4] for item in parsed_ingredients],
                )
                fingerprint = compute_import_fingerprint(
                    category=category,
                    jan_aushadhi_code=None,
                    normalized_brand_name=norm_brand,
                    manufacturer_normalized_name=mfg_norm,
                    dosage_form=dosage_form,
                    pack_label=pack_label,
                    composition_hash=comp_hash,
                )
                if fingerprint in self._fingerprint_cache:
                    stats.skipped += 1
                    continue
                self._fingerprint_cache.add(fingerprint)

                catalog_id = row.get("id", "").strip() or None
                pending_rows.append(
                    {
                        "medicine": {
                            "brand_name": brand_name,
                            "normalized_brand_name": norm_brand,
                            "slug": self._allocate_unique_slug(brand_name, catalog_id),
                            "category": category,
                            "jan_aushadhi_code": None,
                            "manufacturer_id": mfg_id,
                            "dosage_form": dosage_form,
                            "strength": format_medicine_strength(raw_s for _, _, _, raw_s, _ in parsed_ingredients),
                            "route": route,
                            "pack_size": pack_size,
                            "pack_unit": pack_unit,
                            "pack_label": pack_label,
                            "composition_hash": comp_hash,
                            "import_fingerprint": fingerprint,
                            "is_discontinued": is_discontinued,
                        },
                        "ingredients": [
                            {
                                "ingredient_id": ing_id,
                                "ingredient_strength": s_val,
                                "strength_unit": s_unit,
                                "raw_strength_text": raw_s,
                                "display_order": idx,
                            }
                            for idx, (ing_id, s_val, s_unit, raw_s, _) in enumerate(parsed_ingredients, start=1)
                        ],
                        "price": {
                            "mrp": mrp,
                            "selling_price": None,
                            "price_per_unit": _compute_unit_price(mrp, pack_size),
                            "currency": "INR",
                            "source": source_name,
                            "source_url": source_url,
                            "source_reference": f"Catalog ID {catalog_id or 'N/A'}",
                            "verified": False,
                            "verification_status": "unverified",
                            "is_current": True,
                            "last_updated": now,
                        },
                        "source": {
                            "source_name": source_name,
                            "source_url": source_url,
                            "licence": licence,
                            "source_record_id": catalog_id,
                            "import_batch_id": batch_id,
                            "imported_at": now,
                        },
                    }
                )
                stats.inserted += 1

                if len(pending_rows) >= batch_size:
                    self._flush_medicine_batch(pending_rows)
                    pending_rows.clear()

        if pending_rows:
            self._flush_medicine_batch(pending_rows)
            pending_rows.clear()

        batch_row = self.db.get(DataImportBatch, batch_id)
        if batch_row is not None:
            batch_row.records_total = stats.total
            batch_row.records_inserted = stats.inserted
            batch_row.records_skipped = stats.skipped
            batch_row.status = "completed"
            self.db.commit()
        return stats
