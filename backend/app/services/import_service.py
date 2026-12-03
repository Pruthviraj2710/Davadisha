from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Iterable

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import (
    ActiveIngredient,
    DataImportBatch,
    Manufacturer,
    Medicine,
    MedicineIngredient,
    MedicinePrice,
)
from app.utils.normalization import (
    compute_composition_hash,
    infer_route_from_dosage_form,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_text,
    parse_composition_segment,
    parse_pack_size_label,
    parse_strength_text,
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


def refresh_all_search_vectors(db: Session) -> None:
    """Populate PostgreSQL tsvector column across all medicines using normalized brand, code, and ingredients."""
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
                    string_agg(ai.name || ' ' || coalesce(mi.raw_strength_text, ''), ' ') AS names
                FROM medicine_ingredients mi
                JOIN active_ingredients ai ON ai.id = mi.ingredient_id
                GROUP BY mi.medicine_id
            ) ing
            WHERE m.id = ing.medicine_id
            """
        )
    )
    db.execute(
        text(
            """
            UPDATE medicines
            SET search_vector =
                setweight(to_tsvector('english', coalesce(brand_name, '')), 'A') ||
                setweight(to_tsvector('simple', coalesce(jan_aushadhi_code, '')), 'A')
            WHERE search_vector IS NULL
            """
        )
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
                    SELECT string_agg(ai.name || ' ' || coalesce(mi.raw_strength_text, ''), ' ')
                    FROM medicine_ingredients mi
                    JOIN active_ingredients ai ON ai.id = mi.ingredient_id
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
            for row in db.execute(select(ActiveIngredient.id, ActiveIngredient.normalized_name))
        }

    def _get_or_create_manufacturer(self, name: str | None) -> int | None:
        if not name or not name.strip():
            return None
        clean_name = " ".join(name.strip().split())
        norm = normalize_text(clean_name)
        if not norm:
            return None
        if norm in self._mfg_cache:
            return self._mfg_cache[norm]
        mfg = Manufacturer(name=clean_name, normalized_name=norm, country="India")
        self.db.add(mfg)
        self.db.flush()
        self._mfg_cache[norm] = mfg.id
        return mfg.id

    def _get_or_create_ingredient(self, name: str) -> int:
        norm = normalize_ingredient_name(name)
        if not norm:
            norm = normalize_text(name)
        if norm in self._ing_cache:
            return self._ing_cache[norm]
        display = norm.title()
        ing = ActiveIngredient(name=display, normalized_name=norm)
        self.db.add(ing)
        self.db.flush()
        self._ing_cache[norm] = ing.id
        return ing.id

    def import_jan_aushadhi_csv(
        self,
        csv_path: Path,
        source_name: str = "PMBI Jan Aushadhi Rate Card",
        imported_by: int | None = None,
    ) -> ImportStats:
        stats = ImportStats()
        existing_codes = {
            row[0]
            for row in self.db.execute(select(Medicine.jan_aushadhi_code).where(Medicine.jan_aushadhi_code.is_not(None)))
        }
        now = datetime.now(timezone.utc)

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

                med = Medicine(
                    brand_name=name,
                    normalized_brand_name=normalize_text(name),
                    category="jan_aushadhi",
                    jan_aushadhi_code=ja_code,
                    manufacturer_id=None,  # Manufacturer is not present in PMBI rate card CSV
                    dosage_form=dosage_form,
                    route=route,
                    pack_size=pack_qty,
                    pack_unit=pack_unit,
                    pack_label=pack_label,
                    composition_hash=comp_hash,
                    is_discontinued=False,
                )
                self.db.add(med)
                self.db.flush()

                for idx, (ing_id, s_val, s_unit, raw_s) in enumerate(parsed_ingredients, start=1):
                    self.db.add(
                        MedicineIngredient(
                            medicine_id=med.id,
                            ingredient_id=ing_id,
                            strength_value=s_val,
                            strength_unit=s_unit,
                            raw_strength_text=raw_s,
                            display_order=idx,
                        )
                    )

                self.db.add(
                    MedicinePrice(
                        medicine_id=med.id,
                        mrp=mrp,
                        unit_price=_compute_unit_price(mrp, pack_qty),
                        currency="INR",
                        price_source=source_name,
                        source_reference=f"PMBI Drug Code #{ja_code}",
                        verification_status="verified" if mrp is not None else "pending_review",
                        is_current=True,
                        last_updated_at=now,
                    )
                )
                existing_codes.add(ja_code)
                stats.inserted += 1

        self.db.add(
            DataImportBatch(
                source_name=source_name,
                file_name=csv_path.name,
                records_total=stats.total,
                records_inserted=stats.inserted,
                records_skipped=stats.skipped,
                status="completed",
                imported_by=imported_by,
            )
        )
        self.db.commit()
        return stats

    def import_indian_medicine_csv(
        self,
        csv_path: Path,
        source_name: str = "Indian Medicine Catalog (1mg public dataset)",
        imported_by: int | None = None,
        limit: int | None = None,
        batch_size: int = 2000,
    ) -> ImportStats:
        stats = ImportStats()
        now = datetime.now(timezone.utc)
        existing_brands = {
            (row[0], row[1])
            for row in self.db.execute(select(Medicine.normalized_brand_name, Medicine.pack_label))
        }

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
                dedupe_key = (norm_brand, pack_label)
                if dedupe_key in existing_brands:
                    stats.skipped += 1
                    continue
                existing_brands.add(dedupe_key)

                mrp = _to_decimal(row.get("price(₹)") or row.get("mrp"))
                is_discontinued = (row.get("Is_discontinued") or "").strip().upper() == "TRUE"
                mfg_name = row.get("manufacturer_name")

                pack_size, pack_unit, dosage_form = parse_pack_size_label(pack_label)
                if not dosage_form:
                    dosage_form = normalize_dosage_form(brand_name)
                route = infer_route_from_dosage_form(dosage_form)

                mfg_id = self._get_or_create_manufacturer(mfg_name)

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

                med = Medicine(
                    brand_name=brand_name,
                    normalized_brand_name=normalize_text(brand_name),
                    category=category,
                    jan_aushadhi_code=None,
                    manufacturer_id=mfg_id,
                    dosage_form=dosage_form,
                    route=route,
                    pack_size=pack_size,
                    pack_unit=pack_unit,
                    pack_label=pack_label,
                    composition_hash=comp_hash,
                    is_discontinued=is_discontinued,
                )
                self.db.add(med)

                for idx, (ing_id, s_val, s_unit, raw_s, _) in enumerate(parsed_ingredients, start=1):
                    self.db.add(
                        MedicineIngredient(
                            medicine=med,
                            ingredient_id=ing_id,
                            strength_value=s_val,
                            strength_unit=s_unit,
                            raw_strength_text=raw_s,
                            display_order=idx,
                        )
                    )

                self.db.add(
                    MedicinePrice(
                        medicine=med,
                        mrp=mrp,
                        unit_price=_compute_unit_price(mrp, pack_size),
                        currency="INR",
                        price_source=source_name,
                        source_reference=f"Catalog ID {row.get('id', '').strip() or 'N/A'}",
                        verification_status="unverified",
                        is_current=True,
                        last_updated_at=now,
                    )
                )
                stats.inserted += 1

                if stats.inserted % 500 == 0:
                    self.db.flush()
                if stats.inserted % batch_size == 0:
                    self.db.commit()

        self.db.add(
            DataImportBatch(
                source_name=source_name,
                file_name=csv_path.name,
                records_total=stats.total,
                records_inserted=stats.inserted,
                records_skipped=stats.skipped,
                status="completed",
                imported_by=imported_by,
            )
        )
        self.db.commit()
        return stats
