from decimal import Decimal, InvalidOperation
import hashlib
import re
from typing import Iterable

# Explicit Indian pharmacopoeia spelling variants for active ingredients.
INGREDIENT_SYNONYMS: dict[str, str] = {
    "amoxycillin": "amoxicillin",
    "acetaminophen": "paracetamol",
    "frusemide": "furosemide",
    "lignocaine": "lidocaine",
    "salbutamol": "salbutamol",
    "albuterol": "salbutamol",
    "sulphamethoxazole": "sulfamethoxazole",
    "chlorpheniramine": "chlorpheniramine",
    "chlorpheniramine maleate": "chlorpheniramine",
    "chlorphenamine": "chlorpheniramine",
    "dicyclomine": "dicyclomine",
    "dicyclomine hydrochloride": "dicyclomine",
    "dicycloverine": "dicyclomine",
    "pantoprazole sodium": "pantoprazole",
    "omeprazole magnesium": "omeprazole",
    "rabeprazole sodium": "rabeprazole",
    "esomeprazole magnesium": "esomeprazole",
    "atorvastatin calcium": "atorvastatin",
    "rosuvastatin calcium": "rosuvastatin",
    "metformin hydrochloride": "metformin",
    "glimepiride": "glimepiride",
    "amlodipine besilate": "amlodipine",
    "amlodipine besylate": "amlodipine",
    "telmisartan": "telmisartan",
    "losartan potassium": "losartan",
    "cetirizine hydrochloride": "cetirizine",
    "levocetirizine dihydrochloride": "levocetirizine",
    "levocetirizine hydrochloride": "levocetirizine",
    "montelukast sodium": "montelukast",
    "azithromycin dihydrate": "azithromycin",
    "ciprofloxacin hydrochloride": "ciprofloxacin",
    "ofloxacin": "ofloxacin",
    "cefixime trihydrate": "cefixime",
    "cefuroxime axetil": "cefuroxime",
    "clavulanate potassium": "clavulanic acid",
    "potassium clavulanate": "clavulanic acid",
    "clavulanic acid": "clavulanic acid",
    "domperidone maleate": "domperidone",
    "ondansetron hydrochloride": "ondansetron",
    "diclofenac sodium": "diclofenac",
    "diclofenac potassium": "diclofenac",
    "aceclofenac": "aceclofenac",
    "ibuprofen": "ibuprofen",
    "aspirin": "aspirin",
    "acetylsalicylic acid": "aspirin",
    "clopidogrel bisulphate": "clopidogrel",
    "clopidogrel bisulfate": "clopidogrel",
    "thyroxine sodium": "levothyroxine",
    "levothyroxine sodium": "levothyroxine",
    "vitamin d3": "cholecalciferol",
    "cholecalciferol": "cholecalciferol",
    "folic acid": "folic acid",
    "methylcobalamin": "methylcobalamin",
    "mecobalamin": "methylcobalamin",
    "olmesartan medoxomil": "olmesartan",
    "cyproheptadine hydrochloride": "cyproheptadine",
    "tricholine citrate": "tricholine",
    "pyridoxine hydrochloride": "pyridoxine",
    "dextromethorphan hydrobromide": "dextromethorphan",
    "phenylephrine hydrochloride": "phenylephrine",
    "ambroxol hydrochloride": "ambroxol",
    "levosalbutamol": "levosalbutamol",
    "serratiopeptidase": "serratiopeptidase",
}

PHARMACOPOEIA_SUFFIX_RE = re.compile(
    r"\b(?:i\.?\s*p\.?|b\.?\s*p\.?|u\.?\s*s\.?\s*p\.?|ph\.?\s*eur\.?)(?=\W|$)",
    re.IGNORECASE,
)
WHITESPACE_RE = re.compile(r"\s+")

CONCENTRATION_RE = re.compile(
    r"^\s*(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g|gm|gms|iu|ml)\s*/\s*(\d*(?:\.\d+)?)\s*(ml|g|gm|l)\s*$",
    re.IGNORECASE,
)
SIMPLE_STRENGTH_RE = re.compile(
    r"^\s*(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g|gms?|iu|ml|l|%\s*w/w|%\s*w/v|%\s*v/v|%)\s*$",
    re.IGNORECASE,
)
PACK_LABEL_RE = re.compile(
    r"^\s*(?:strip|bottle|tube|packet|box|vial|ampoule|jar|sachet|blister|inhaler|dropper|pen|syringe|cartridge|container|tin|pouch|kit)?\s*(?:of\s+)?(\d+(?:\.\d+)?)\s+(.+?)\s*$",
    re.IGNORECASE,
)


def normalize_text(value: str | None) -> str:
    """Normalize general text to lowercase collapsed whitespace."""
    if not value:
        return ""
    return WHITESPACE_RE.sub(" ", value.strip()).lower()


def normalize_ingredient_name(name: str | None) -> str:
    """Normalize an active ingredient name and apply known pharmacopoeia synonyms."""
    if not name:
        return ""
    cleaned = PHARMACOPOEIA_SUFFIX_RE.sub("", name)
    cleaned = re.sub(r"\([^)]*\)", " ", cleaned)
    cleaned = WHITESPACE_RE.sub(" ", cleaned.strip(" ,;:-")).lower()
    if cleaned in INGREDIENT_SYNONYMS:
        return INGREDIENT_SYNONYMS[cleaned]
    return cleaned


def normalize_dosage_form(dosage_form: str | None) -> str | None:
    """Normalize dosage form while strictly preserving release profile and formulation distinctions."""
    if not dosage_form:
        return None
    raw = WHITESPACE_RE.sub(" ", dosage_form.strip()).lower()
    if not raw:
        return None

    if "tablet" in raw or raw in {"tab", "tabs"}:
        if any(k in raw for k in ("sr", "sustained")):
            return "Tablet SR"
        if any(k in raw for k in ("er", "extended", "xr")):
            return "Tablet ER"
        if any(k in raw for k in ("cr", "controlled")):
            return "Tablet CR"
        if any(k in raw for k in ("pr", "prolonged")):
            return "Tablet PR"
        if any(k in raw for k in ("mr", "modified")):
            return "Tablet MR"
        if any(k in raw for k in ("gr", "gastro-resistant", "gastro resistant", "enteric")):
            return "Tablet EC"
        if "dt" in raw or "dispersible" in raw:
            return "Tablet DT"
        if "md" in raw or "mouth dissolving" in raw or "orodispersible" in raw:
            return "Tablet MD"
        if "chewable" in raw:
            return "Chewable Tablet"
        if "effervescent" in raw:
            return "Effervescent Tablet"
        return "Tablet"

    if "capsule" in raw or raw in {"cap", "caps"}:
        if any(k in raw for k in ("sr", "sustained")):
            return "Capsule SR"
        if any(k in raw for k in ("er", "extended")):
            return "Capsule ER"
        if any(k in raw for k in ("pr", "prolonged")):
            return "Capsule PR"
        if any(k in raw for k in ("gr", "gastro-resistant", "enteric")):
            return "Capsule EC"
        if "soft" in raw:
            return "Softgel Capsule"
        return "Capsule"

    if "rotacap" in raw:
        return "Rotacap"
    if "respule" in raw:
        return "Respules"
    if "eye drop" in raw or "ophthalmic" in raw:
        return "Eye Drops"
    if "ear drop" in raw or "otic" in raw:
        return "Ear Drops"
    if "nasal drop" in raw:
        return "Nasal Drops"
    if "nasal spray" in raw:
        return "Nasal Spray"
    if "oral drop" in raw or "drop" in raw:
        return "Drops" if "oral" not in raw else "Oral Drops"
    if "expectorant" in raw:
        return "Syrup"
    if "syrup" in raw:
        return "Syrup"
    if "suspension" in raw:
        return "Suspension"
    if "oral solution" in raw or "solution" in raw:
        return "Solution"
    if "injection" in raw or raw == "inj":
        return "Injection"
    if "infusion" in raw:
        return "Infusion"
    if "rectal cream" in raw:
        return "Rectal Cream"
    if "cream" in raw:
        return "Cream"
    if "ointment" in raw:
        return "Ointment"
    if "gel" in raw:
        return "Gel"
    if "lotion" in raw:
        return "Lotion"
    if "inhaler" in raw:
        return "Inhaler"
    if "powder" in raw:
        return "Powder"
    if "sachet" in raw:
        return "Sachet"
    if "lozenge" in raw:
        return "Lozenges"
    if "suppository" in raw:
        return "Suppository"
    if "patch" in raw:
        return "Patch"

    return raw.title()


def infer_route_from_dosage_form(dosage_form: str | None) -> str | None:
    """Infer route only when unambiguous from the normalized dosage form."""
    if not dosage_form:
        return None
    df = dosage_form.lower()
    if any(k in df for k in ("tablet", "capsule", "syrup", "suspension", "sachet", "oral", "lozenge")):
        return "Oral"
    if "eye" in df or "ophthalmic" in df:
        return "Ophthalmic"
    if "ear" in df or "otic" in df:
        return "Otic"
    if "nasal" in df:
        return "Nasal"
    if "rectal" in df:
        return "Rectal"
    if any(k in df for k in ("cream", "ointment", "gel", "lotion")):
        return "Topical"
    if any(k in df for k in ("inhaler", "rotacap", "respule")):
        return "Inhalation"
    if any(k in df for k in ("injection", "infusion")):
        return "Parenteral"
    return None


COMPOSITION_PART_RE = re.compile(r"^\s*(.+?)\s*\(([^)]+)\)\s*$")


def parse_strength_text(raw_text: str | None) -> tuple[Decimal | None, str | None]:
    """Parse raw strength text such as '500mg' or '200mg/5ml' into (Decimal, unit)."""
    return parse_strength_string(raw_text)


def parse_composition_segment(segment: str | None) -> tuple[str, Decimal | None, str | None, str | None] | None:
    """Parse segment such as 'Amoxycillin (500mg)' -> (name, strength_val, strength_unit, raw_strength)."""
    if not segment:
        return None
    cleaned = WHITESPACE_RE.sub(" ", segment.strip())
    if not cleaned:
        return None
    match = COMPOSITION_PART_RE.match(cleaned)
    if match:
        ing_name = match.group(1).strip()
        raw_strength = match.group(2).strip()
        s_val, s_unit = parse_strength_string(raw_strength)
        return ing_name, s_val, s_unit, raw_strength or None
    return cleaned, None, None, None


def parse_strength_string(raw_text: str | None) -> tuple[Decimal | None, str | None]:
    """Parse raw strength text such as '500mg' or '200mg/5ml' into (Decimal, unit)."""
    if not raw_text:
        return None, None
    text = WHITESPACE_RE.sub(" ", raw_text.strip())

    conc_match = CONCENTRATION_RE.match(text)
    if conc_match:
        num_val = Decimal(conc_match.group(1))
        num_unit = conc_match.group(2).lower()
        den_raw = conc_match.group(3)
        den_val = Decimal(den_raw) if den_raw else Decimal("1")
        den_unit = conc_match.group(4).lower()
        if den_val > 0:
            norm_num_val, norm_num_unit = normalize_strength(num_val, num_unit)
            norm_den_val, norm_den_unit = normalize_strength(den_val, den_unit)
            if norm_num_val is not None and norm_den_val and norm_num_unit and norm_den_unit:
                per_unit = (norm_num_val / norm_den_val).quantize(Decimal("0.0001")).normalize()
                return per_unit, f"{norm_num_unit}/{norm_den_unit}"

    simple_match = SIMPLE_STRENGTH_RE.match(text)
    if simple_match:
        val = Decimal(simple_match.group(1))
        unit = WHITESPACE_RE.sub("", simple_match.group(2).lower())
        return val, unit

    return None, None


parse_strength_text = parse_strength_string


COMPOSITION_SEGMENT_RE = re.compile(r"^\s*(.+?)\s*\(([^()]+)\)\s*$")


def parse_composition_segment(segment: str | None) -> tuple[str, Decimal | None, str | None, str | None] | None:
    """Parse segments such as 'Amoxycillin  (500mg)' -> ('Amoxycillin', Decimal('500'), 'mg', '500mg')."""
    if not segment:
        return None
    cleaned = WHITESPACE_RE.sub(" ", segment.strip())
    if not cleaned:
        return None
    match = COMPOSITION_SEGMENT_RE.match(cleaned)
    if not match:
        return cleaned, None, None, None
    name_part = match.group(1).strip()
    raw_strength = match.group(2).strip()
    s_val, s_unit = parse_strength_string(raw_strength)
    return name_part, s_val, s_unit, raw_strength


def parse_pack_size_label(label: str | None) -> tuple[Decimal | None, str | None, str | None]:
    """Parse pack size labels such as 'strip of 10 tablets' -> (10, 'tablet', 'Tablet')."""
    if not label:
        return None, None, None
    cleaned = WHITESPACE_RE.sub(" ", label.strip())
    match = PACK_LABEL_RE.match(cleaned)
    if not match:
        return None, None, normalize_dosage_form(cleaned)
    try:
        qty = Decimal(match.group(1))
    except InvalidOperation:
        qty = None
    rest = match.group(2).strip()
    parts = rest.split(" ", 1)
    unit = parts[0].lower() if parts else None
    dosage_form = normalize_dosage_form(rest)
    if unit in {"ml", "gm", "g", "mg", "l"} and len(parts) > 1:
        dosage_form = normalize_dosage_form(parts[1])
    elif unit in {"tablets", "tablet", "capsules", "capsule", "injections", "lozenges", "sachets", "respules"}:
        unit = unit.rstrip("s")
    return qty, unit, dosage_form


def normalize_strength(value: Decimal | float | int | str | None, unit: str | None) -> tuple[Decimal | None, str | None]:
    """Convert mass/volume strength units to canonical comparison units without altering ratios."""
    if value is None or not unit:
        return None, None
    try:
        dec_val = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None, None

    u = WHITESPACE_RE.sub("", unit.strip().lower().replace(".", ""))
    if "/" in u:
        num_u, den_u = u.split("/", 1)
        norm_num, norm_num_u = normalize_strength(dec_val, num_u)
        norm_den, norm_den_u = normalize_strength(Decimal("1"), den_u)
        if norm_num is not None and norm_den and norm_num_u and norm_den_u:
            return (norm_num / norm_den).normalize(), f"{norm_num_u}/{norm_den_u}"
        return dec_val.normalize(), u

    if u in {"g", "gm", "gms", "gram", "grams"}:
        return (dec_val * Decimal("1000")).normalize(), "mg"
    if u in {"mg", "mgs", "milligram", "milligrams"}:
        return dec_val.normalize(), "mg"
    if u in {"mcg", "ug", "microgram", "micrograms"}:
        return (dec_val / Decimal("1000")).normalize(), "mg"
    if u in {"ml", "milliliter", "millilitre"}:
        return dec_val.normalize(), "ml"
    if u in {"l", "ltr", "liter", "litre"}:
        return (dec_val * Decimal("1000")).normalize(), "ml"
    if u in {"iu"}:
        return dec_val.normalize(), "iu"
    if u in {"%", "percent", "%w/w", "%w/v", "%v/v", "w/w", "w/v", "v/v"}:
        return dec_val.normalize(), u
    return dec_val.normalize(), u


def compute_composition_hash(
    dosage_form: str | None,
    route: str | None,
    ingredients: Iterable[tuple[int, Decimal | None, str | None]],
) -> str | None:
    """
    Compute deterministic SHA-256 hash for exact equivalence matching.
    Returns None if dosage_form is missing or any ingredient lacks a numeric strength & unit.
    """
    norm_df = normalize_dosage_form(dosage_form)
    if not norm_df:
        return None

    parts: list[str] = []
    for ingredient_id, strength_val, strength_unit in ingredients:
        norm_val, norm_unit = normalize_strength(strength_val, strength_unit)
        if norm_val is None or not norm_unit:
            return None
        val_str = format(norm_val, "f")
        if "." in val_str:
            val_str = val_str.rstrip("0").rstrip(".")
        parts.append(f"{ingredient_id}:{val_str}:{norm_unit}")

    if not parts:
        return None

    parts.sort()
    eff_route = normalize_text(route or infer_route_from_dosage_form(norm_df) or "unspecified")
    canonical = f"{norm_df.lower()}|{eff_route}|{'+'.join(parts)}"
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


SLUG_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


def slugify_medicine_name(brand_name: str | None, suffix: str | None = None) -> str:
    """Create a URL-safe lowercase slug for a medicine product."""
    base = SLUG_NON_ALNUM_RE.sub("-", (brand_name or "").lower()).strip("-")
    if not base:
        base = "medicine"
    if suffix:
        clean_suffix = SLUG_NON_ALNUM_RE.sub("-", suffix.lower()).strip("-")
        if clean_suffix:
            return f"{base[:360]}-{clean_suffix[:35]}".strip("-")
    return base[:400]


def format_medicine_strength(raw_strengths: Iterable[str | None]) -> str | None:
    """Format single or combination ingredient strengths into a display summary."""
    parts = [WHITESPACE_RE.sub(" ", s.strip()) for s in raw_strengths if s and s.strip()]
    if not parts:
        return None
    joined = " + ".join(parts)
    return joined[:255]


def compute_import_fingerprint(
    category: str,
    jan_aushadhi_code: str | None,
    normalized_brand_name: str,
    manufacturer_normalized_name: str | None,
    dosage_form: str | None,
    pack_label: str | None,
    composition_hash: str | None,
) -> str:
    """Compute a deterministic SHA-256 fingerprint to prevent duplicate imported medicines."""
    if jan_aushadhi_code:
        canonical = f"ja|{jan_aushadhi_code.strip().lower()}"
    else:
        canonical = "|".join(
            [
                normalize_text(category),
                normalize_text(normalized_brand_name),
                normalize_text(manufacturer_normalized_name),
                normalize_text(dosage_form),
                normalize_text(pack_label),
                normalize_text(composition_hash),
            ]
        )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
