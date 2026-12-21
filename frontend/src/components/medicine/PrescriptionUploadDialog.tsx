import { FileUp, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";

interface PrescriptionUploadDialogProps {
  open: boolean;
  onClose: () => void;
}

export function PrescriptionUploadDialog({ open, onClose }: PrescriptionUploadDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FileUp className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                {t("previewDialog.title")}
              </h2>
              <p className="text-xs text-slate-600">{t("previewDialog.noteTitle")}</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" aria-label={t("previewDialog.closeAria")} onClick={onClose}>
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <p className="text-sm leading-relaxed text-slate-700">
          {t("previewDialog.description")}
        </p>
        <p className="text-sm leading-relaxed text-slate-700">
          {t("previewDialog.noteBody")}
        </p>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
          <Link
            to="/search"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            {t("previewDialog.goToSearch")}
          </Link>
        </div>
      </div>
    </dialog>
  );
}
