import { AlertTriangle, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import type {
  AdminIngredientInput,
  AdminMedicineCreatePayload,
  AdminMedicineRow,
  AdminMedicineUpdatePayload,
  AdminPriceUpdatePayload,
  MedicineCategory,
  VerificationStatus,
} from "@/types/medicine";

function useNativeDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [onClose]);

  return ref;
}

export function ConfirmActionDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  confirmVariant = "default",
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: "default" | "destructive";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const dialogRef = useNativeDialog(open, onCancel);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/45"
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-800">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h1 id={titleId} className="text-lg font-semibold text-slate-900">
              {title}
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">{description}</p>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2.5 pt-2">
          <Button type="button" variant="outline" autoFocus onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Processing..." : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

interface IngredientDraft {
  key: string;
  ingredient_name: string;
  raw_strength_text: string;
}

export function MedicineFormDialog({
  open,
  mode,
  initialMedicine,
  submitting,
  onClose,
  onSubmitCreate,
  onSubmitEdit,
}: {
  open: boolean;
  mode: "create" | "edit";
  initialMedicine: AdminMedicineRow | null;
  submitting: boolean;
  onClose: () => void;
  onSubmitCreate: (payload: AdminMedicineCreatePayload) => Promise<void>;
  onSubmitEdit: (medicineId: number, payload: AdminMedicineUpdatePayload) => Promise<void>;
}) {
  const titleId = useId();
  const dialogRef = useNativeDialog(open, onClose);

  const [brandName, setBrandName] = useState("");
  const [category, setCategory] = useState<MedicineCategory>("branded");
  const [jaCode, setJaCode] = useState("");
  const [manufacturerName, setManufacturerName] = useState("");
  const [dosageForm, setDosageForm] = useState("");
  const [route, setRoute] = useState("");
  const [packSize, setPackSize] = useState("");
  const [packUnit, setPackUnit] = useState("");
  const [packLabel, setPackLabel] = useState("");
  const [isDiscontinued, setIsDiscontinued] = useState(false);
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([]);

  const [includeInitialPrice, setIncludeInitialPrice] = useState(false);
  const [initialMrp, setInitialMrp] = useState("");
  const [initialSource, setInitialSource] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setConfirmStep(false);
    setIncludeInitialPrice(false);
    setInitialMrp("");
    setInitialSource("");

    if (mode === "edit" && initialMedicine) {
      setBrandName(initialMedicine.brand_name);
      setCategory(initialMedicine.category);
      setJaCode(initialMedicine.jan_aushadhi_code ?? "");
      setManufacturerName(initialMedicine.manufacturer_name ?? "");
      setDosageForm(initialMedicine.dosage_form ?? "");
      setRoute(initialMedicine.route ?? "");
      setPackSize(initialMedicine.pack_size !== null ? String(initialMedicine.pack_size) : "");
      setPackUnit(initialMedicine.pack_unit ?? "");
      setPackLabel(initialMedicine.pack_label ?? "");
      setIsDiscontinued(initialMedicine.is_discontinued);
      const initialIngs = initialMedicine.ingredients ?? [];
      setIngredients(
        initialIngs.length > 0
          ? initialIngs.map((ing, idx) => ({
              key: `${ing.ingredient_id}-${idx}`,
              ingredient_name: ing.ingredient_name,
              raw_strength_text:
                ing.raw_strength_text ??
                (ing.ingredient_strength !== null ? `${ing.ingredient_strength}${ing.strength_unit ?? ""}` : ""),
            }))
          : [{ key: "row-0", ingredient_name: "", raw_strength_text: "" }]
      );
    } else {
      setBrandName("");
      setCategory("generic");
      setJaCode("");
      setManufacturerName("");
      setDosageForm("Tablet");
      setRoute("Oral");
      setPackSize("");
      setPackUnit("tablet");
      setPackLabel("");
      setIsDiscontinued(false);
      setIngredients([{ key: "row-0", ingredient_name: "", raw_strength_text: "" }]);
    }
  }, [open, mode, initialMedicine]);

  const validateAndBuildIngredients = (): AdminIngredientInput[] | null => {
    const cleaned = ingredients
      .map((item) => ({
        ingredient_name: item.ingredient_name.trim(),
        raw_strength_text: item.raw_strength_text.trim() || null,
      }))
      .filter((item) => item.ingredient_name.length > 0 || (item.raw_strength_text ?? "").length > 0);

    for (const item of cleaned) {
      if (!item.ingredient_name) {
        setFormError("Each non-empty composition row must specify an active ingredient name.");
        return null;
      }
    }
    return cleaned;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (!brandName.trim()) {
      setFormError("Brand / product name is required.");
      return;
    }

    if (packSize.trim()) {
      const numericPack = Number(packSize.trim());
      if (!Number.isFinite(numericPack) || numericPack <= 0) {
        setFormError("Pack size must be a positive number.");
        return;
      }
    }

    const parsedIngredients = validateAndBuildIngredients();
    if (parsedIngredients === null) return;

    if (mode === "create" && includeInitialPrice) {
      const mrpNum = Number(initialMrp.trim());
      if (!Number.isFinite(mrpNum) || mrpNum <= 0) {
        setFormError("Initial MRP must be a positive number.");
        return;
      }
      if (!initialSource.trim()) {
        setFormError("Price source is required when adding an initial price.");
        return;
      }
    }

    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }

    const common = {
      brand_name: brandName.trim(),
      category,
      jan_aushadhi_code: jaCode.trim() || null,
      manufacturer_name: manufacturerName.trim() || null,
      dosage_form: dosageForm.trim() || null,
      route: route.trim() || null,
      pack_size: packSize.trim() ? packSize.trim() : null,
      pack_unit: packUnit.trim() || null,
      pack_label: packLabel.trim() || null,
      is_discontinued: isDiscontinued,
      ingredients: parsedIngredients,
    };

    try {
      if (mode === "create") {
        const createPayload: AdminMedicineCreatePayload = {
          ...common,
          initial_price: includeInitialPrice
            ? {
                mrp: initialMrp.trim(),
                currency: "INR",
                source: initialSource.trim(),
                verification_status: "pending_review",
                mark_verified: false,
              }
            : null,
        };
        await onSubmitCreate(createPayload);
      } else if (initialMedicine) {
        await onSubmitEdit(initialMedicine.id, common);
      }
    } catch (err) {
      setConfirmStep(false);
      setFormError(err instanceof ApiError || err instanceof Error ? err.message : "Unable to save medicine record.");
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/45"
    >
      <form onSubmit={handleSubmit} className="max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 id={titleId} className="text-lg font-bold text-slate-900">
              {mode === "create" ? "Add Medicine Record" : `Edit Medicine #${initialMedicine?.id}`}
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Changes recompute composition hashes and are recorded in the PostgreSQL admin audit log.
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close medicine dialog">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-5 space-y-4">
          {formError && (
            <Alert variant="error" role="alert">
              <AlertTitle>Validation Error</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="admin-brand-name" className="block text-xs font-medium text-slate-700">
                Brand / Generic Product Name <span aria-hidden="true">*</span>
              </label>
              <Input
                id="admin-brand-name"
                value={brandName}
                onChange={(e) => {
                  setBrandName(e.target.value);
                  setConfirmStep(false);
                }}
                required
                placeholder="e.g., Dolo 650 Tablet"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-category" className="block text-xs font-medium text-slate-700">
                Category
              </label>
              <select
                id="admin-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as MedicineCategory);
                  setConfirmStep(false);
                }}
                className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="branded">Branded</option>
                <option value="generic">Generic</option>
                <option value="jan_aushadhi">Jan Aushadhi (PMBI)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-ja-code" className="block text-xs font-medium text-slate-700">
                Jan Aushadhi Code (if PMBI)
              </label>
              <Input
                id="admin-ja-code"
                value={jaCode}
                onChange={(e) => {
                  setJaCode(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="Optional PMBI Drug Code"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-mfg" className="block text-xs font-medium text-slate-700">
                Manufacturer
              </label>
              <Input
                id="admin-mfg"
                value={manufacturerName}
                onChange={(e) => {
                  setManufacturerName(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g., Micro Labs Ltd"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-dosage-form" className="block text-xs font-medium text-slate-700">
                Dosage Form
              </label>
              <Input
                id="admin-dosage-form"
                value={dosageForm}
                onChange={(e) => {
                  setDosageForm(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g., Tablet, Tablet SR, Capsule, Syrup"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-route" className="block text-xs font-medium text-slate-700">
                Route
              </label>
              <Input
                id="admin-route"
                value={route}
                onChange={(e) => {
                  setRoute(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g., Oral, Intravenous, Topical"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <label htmlFor="admin-pack-size" className="block text-xs font-medium text-slate-700">
                  Pack Size
                </label>
                <Input
                  id="admin-pack-size"
                  type="text"
                  inputMode="decimal"
                  value={packSize}
                  onChange={(e) => {
                    setPackSize(e.target.value);
                    setConfirmStep(false);
                  }}
                  placeholder="10"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="admin-pack-unit" className="block text-xs font-medium text-slate-700">
                  Pack Unit
                </label>
                <Input
                  id="admin-pack-unit"
                  value={packUnit}
                  onChange={(e) => {
                    setPackUnit(e.target.value);
                    setConfirmStep(false);
                  }}
                  placeholder="tablet / ml"
                />
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="admin-pack-label" className="block text-xs font-medium text-slate-700">
                Pack Label
              </label>
              <Input
                id="admin-pack-label"
                value={packLabel}
                onChange={(e) => {
                  setPackLabel(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g., strip of 10 tablets"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              id="admin-discontinued"
              type="checkbox"
              checked={isDiscontinued}
              onChange={(e) => {
                setIsDiscontinued(e.target.checked);
                setConfirmStep(false);
              }}
              className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
            />
            <label htmlFor="admin-discontinued" className="text-xs font-medium text-slate-700">
              Mark medicine as discontinued
            </label>
          </div>

          {/* Active Ingredients */}
          <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <legend className="px-1 text-xs font-semibold text-slate-800">Active Ingredients &amp; Strengths</legend>
            {ingredients.map((row, idx) => (
              <div key={row.key} className="grid gap-2 sm:grid-cols-[1fr_160px_auto] sm:items-center">
                <Input
                  aria-label={`Ingredient ${idx + 1} name`}
                  placeholder="Active ingredient (e.g., Paracetamol)"
                  value={row.ingredient_name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setIngredients((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, ingredient_name: val } : item))
                    );
                    setConfirmStep(false);
                  }}
                />
                <Input
                  aria-label={`Ingredient ${idx + 1} strength`}
                  placeholder="Strength (e.g., 500mg)"
                  value={row.raw_strength_text}
                  onChange={(e) => {
                    const val = e.target.value;
                    setIngredients((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, raw_strength_text: val } : item))
                    );
                    setConfirmStep(false);
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ingredient row ${idx + 1}`}
                  onClick={() => {
                    setIngredients((prev) =>
                      prev.length > 1 ? prev.filter((_, i) => i !== idx) : [{ key: "row-0", ingredient_name: "", raw_strength_text: "" }]
                    );
                    setConfirmStep(false);
                  }}
                >
                  <Trash2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIngredients((prev) => [
                  ...prev,
                  { key: `row-${Date.now()}-${prev.length}`, ingredient_name: "", raw_strength_text: "" },
                ]);
                setConfirmStep(false);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Add Ingredient
            </Button>
          </fieldset>

          {mode === "create" && (
            <fieldset className="space-y-3 rounded-xl border border-slate-200 p-4">
              <legend className="px-1 text-xs font-semibold text-slate-800">Optional Initial Price</legend>
              <div className="flex items-center gap-2">
                <input
                  id="admin-add-initial-price"
                  type="checkbox"
                  checked={includeInitialPrice}
                  onChange={(e) => {
                    setIncludeInitialPrice(e.target.checked);
                    setConfirmStep(false);
                  }}
                  className="h-4 w-4 rounded border-slate-300 accent-emerald-700"
                />
                <label htmlFor="admin-add-initial-price" className="text-xs font-medium text-slate-700">
                  Include initial unverified price record (pending admin verification)
                </label>
              </div>
              {includeInitialPrice && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor="admin-init-mrp" className="block text-xs font-medium text-slate-700">
                      MRP (INR)
                    </label>
                    <Input
                      id="admin-init-mrp"
                      inputMode="decimal"
                      value={initialMrp}
                      onChange={(e) => {
                        setInitialMrp(e.target.value);
                        setConfirmStep(false);
                      }}
                      placeholder="e.g., 30.00"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="admin-init-source" className="block text-xs font-medium text-slate-700">
                      Price Source
                    </label>
                    <Input
                      id="admin-init-source"
                      value={initialSource}
                      onChange={(e) => {
                        setInitialSource(e.target.value);
                        setConfirmStep(false);
                      }}
                      placeholder="e.g., Manual Packaging Inspection"
                    />
                  </div>
                </div>
              )}
            </fieldset>
          )}

          {confirmStep && (
            <Alert variant="warning">
              <AlertTitle>Confirm Admin Write</AlertTitle>
              <AlertDescription>
                Review the composition and metadata above. Click{" "}
                <strong>{mode === "create" ? "Confirm & Create" : "Confirm & Save Changes"}</strong> to persist to
                PostgreSQL and record an audit log entry.
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-200 pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? "Saving..."
                : confirmStep
                ? mode === "create"
                  ? "Confirm & Create"
                  : "Confirm & Save Changes"
                : mode === "create"
                ? "Review & Create"
                : "Review Changes"}
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

export function PriceUpdateDialog({
  open,
  medicine,
  submitting,
  onClose,
  onSubmitPrice,
}: {
  open: boolean;
  medicine: AdminMedicineRow | null;
  submitting: boolean;
  onClose: () => void;
  onSubmitPrice: (medicineId: number, payload: AdminPriceUpdatePayload) => Promise<void>;
}) {
  const titleId = useId();
  const dialogRef = useNativeDialog(open, onClose);

  const [mrp, setMrp] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [source, setSource] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceReference, setSourceReference] = useState("");
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>("pending_review");
  const [markVerified, setMarkVerified] = useState(false);
  const [effectiveDate, setEffectiveDate] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);

  useEffect(() => {
    if (!open || !medicine) return;
    const cp = medicine.current_price;
    setFormError(null);
    setConfirmStep(false);
    setMrp(cp?.mrp !== null && cp?.mrp !== undefined ? String(cp.mrp) : "");
    setSellingPrice(cp?.selling_price !== null && cp?.selling_price !== undefined ? String(cp.selling_price) : "");
    setCurrency(cp?.currency ?? "INR");
    setSource(cp?.source ?? "");
    setSourceUrl(cp?.source_url ?? "");
    setSourceReference(cp?.source_reference ?? "");
    // Never default a price update to verified automatically — require explicit admin choice.
    setVerificationStatus(cp?.verified ? "verified" : (cp?.verification_status as VerificationStatus) || "pending_review");
    setMarkVerified(false);
    setEffectiveDate(new Date().toISOString().slice(0, 10));
  }, [open, medicine]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!medicine) return;
    setFormError(null);

    if (!source.trim() || source.trim().length < 2) {
      setFormError("Price source name is required (at least 2 characters).");
      return;
    }

    const cleanMrp = mrp.trim();
    const cleanSelling = sellingPrice.trim();
    const mrpVal = cleanMrp ? Number(cleanMrp) : null;
    const sellingVal = cleanSelling ? Number(cleanSelling) : null;

    if (cleanMrp && (!Number.isFinite(mrpVal) || (mrpVal ?? -1) < 0)) {
      setFormError("MRP must be zero or a positive number.");
      return;
    }
    if (cleanSelling && (!Number.isFinite(sellingVal) || (sellingVal ?? -1) < 0)) {
      setFormError("Selling price must be zero or a positive number.");
      return;
    }
    if (!cleanMrp && !cleanSelling && verificationStatus !== "deprecated") {
      setFormError("Provide an MRP or selling price.");
      return;
    }
    if (verificationStatus === "verified" && !markVerified) {
      setFormError("Please check the explicit verification confirmation checkbox to mark this price as verified.");
      return;
    }
    if (verificationStatus === "verified" && !((sellingVal ?? 0) > 0 || (mrpVal ?? 0) > 0)) {
      setFormError("Verified prices must have a positive MRP or selling price.");
      return;
    }

    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }

    try {
      await onSubmitPrice(medicine.id, {
        mrp: cleanMrp || null,
        selling_price: cleanSelling || null,
        currency: currency.trim().toUpperCase() || "INR",
        source: source.trim(),
        source_url: sourceUrl.trim() || null,
        source_reference: sourceReference.trim() || null,
        verification_status: verificationStatus,
        mark_verified: verificationStatus === "verified" ? markVerified : false,
        last_updated: effectiveDate ? `${effectiveDate}T12:00:00Z` : null,
      });
    } catch (err) {
      setConfirmStep(false);
      setFormError(err instanceof ApiError || err instanceof Error ? err.message : "Failed to update price.");
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/45"
    >
      <form onSubmit={handleSubmit} className="max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 id={titleId} className="text-lg font-bold text-slate-900">
              Update Price &amp; Provenance
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              {medicine?.brand_name} (ID #{medicine?.id})
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close price dialog">
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-4 space-y-4">
          {medicine?.current_price && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-semibold text-slate-700">Current: </span>
                <span className="tabular-nums text-slate-900">
                  {formatCurrency(
                    medicine.current_price.selling_price ?? medicine.current_price.mrp,
                    medicine.current_price.currency
                  )}
                </span>{" "}
                <span className="text-slate-500">({medicine.current_price.source})</span>
              </div>
              <div className="flex items-center gap-2">
                {medicine.current_price.verified ? (
                  <Badge variant="emerald">Verified</Badge>
                ) : (
                  <Badge variant="amber">{medicine.current_price.verification_status}</Badge>
                )}
                <span className="text-slate-500">{formatDate(medicine.current_price.last_updated)}</span>
              </div>
            </div>
          )}

          {formError && (
            <Alert variant="error" role="alert">
              <AlertTitle>Price Update Rejected</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="price-mrp" className="block text-xs font-medium text-slate-700">
                MRP
              </label>
              <Input
                id="price-mrp"
                inputMode="decimal"
                value={mrp}
                onChange={(e) => {
                  setMrp(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g., 30.00"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="price-selling" className="block text-xs font-medium text-slate-700">
                Selling Price
              </label>
              <Input
                id="price-selling"
                inputMode="decimal"
                value={sellingPrice}
                onChange={(e) => {
                  setSellingPrice(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="Optional"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="price-date" className="block text-xs font-medium text-slate-700">
                Effective Date
              </label>
              <Input
                id="price-date"
                type="date"
                value={effectiveDate}
                onChange={(e) => {
                  setEffectiveDate(e.target.value);
                  setConfirmStep(false);
                }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="price-source" className="block text-xs font-medium text-slate-700">
                Price Source <span aria-hidden="true">*</span>
              </label>
              <Input
                id="price-source"
                required
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="e.g., PMBI Jan Aushadhi Rate Card"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="price-status" className="block text-xs font-medium text-slate-700">
                Verification Status
              </label>
              <select
                id="price-status"
                value={verificationStatus}
                onChange={(e) => {
                  const nextStatus = e.target.value as VerificationStatus;
                  setVerificationStatus(nextStatus);
                  if (nextStatus !== "verified") setMarkVerified(false);
                  setConfirmStep(false);
                }}
                className="flex min-h-[44px] w-full rounded-lg border border-input bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="pending_review">pending_review</option>
                <option value="unverified">unverified</option>
                <option value="verified">verified</option>
                <option value="deprecated">deprecated</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="price-source-url" className="block text-xs font-medium text-slate-700">
                Source URL
              </label>
              <Input
                id="price-source-url"
                value={sourceUrl}
                onChange={(e) => {
                  setSourceUrl(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="https://..."
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="price-source-ref" className="block text-xs font-medium text-slate-700">
                Source Reference
              </label>
              <Input
                id="price-source-ref"
                value={sourceReference}
                onChange={(e) => {
                  setSourceReference(e.target.value);
                  setConfirmStep(false);
                }}
                placeholder="Circular / invoice / drug code"
              />
            </div>
          </div>

          {verificationStatus === "verified" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
              <div className="flex items-start gap-2.5">
                <input
                  id="price-explicit-verify"
                  type="checkbox"
                  checked={markVerified}
                  onChange={(e) => {
                    setMarkVerified(e.target.checked);
                    setConfirmStep(false);
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-emerald-400 accent-emerald-700"
                />
                <label htmlFor="price-explicit-verify" className="text-xs font-medium leading-relaxed text-emerald-950">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    Explicitly confirm price verification:
                  </span>{" "}
                  I verified this price directly against the cited source and effective date.
                </label>
              </div>
            </div>
          )}

          {confirmStep && (
            <Alert variant="warning">
              <AlertTitle>Confirm Price Update</AlertTitle>
              <AlertDescription>
                Previous current price rows will be archived (`is_current = false`), this price becomes active, and an
                audit log entry will be recorded.
              </AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-200 pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving..." : confirmStep ? "Confirm & Update Price" : "Review Price Update"}
            </Button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
