import { Camera, FileUp, ShieldAlert, X } from "lucide-react";
import { type ChangeEvent, useEffect, useId, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";

interface PrescriptionUploadDialogProps {
  open: boolean;
  onClose: () => void;
}

export function PrescriptionUploadDialog({ open, onClose }: PrescriptionUploadDialogProps) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSelectedFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    onClose();
    navigate("/prescription", { state: { initialFile: file } });
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
      className="w-[min(92vw,32rem)] rounded-lg border border-[#D5E0DA] bg-white p-0 text-[#172F27] shadow-xl backdrop:bg-[#172F27]/45"
    >
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 id={titleId} className="text-lg font-bold text-[#172F27]">
              {t("previewDialog.title")}
            </h2>
            <p id={descId} className="text-xs leading-relaxed text-[#485D55] sm:text-sm">
              {t("previewDialog.subtitle")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("previewDialog.closeAria")}
            onClick={onClose}
            className="shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="space-y-3 rounded-lg border border-dashed border-[#C6D8CE] bg-[#F6F8F5] p-4">
          <p className="text-xs font-medium text-[#172F27]">{t("previewDialog.formatsBadge")}</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.tif,.tiff,.bmp,.pdf,image/png,image/jpeg,image/webp,image/tiff,image/bmp,application/pdf"
            onChange={handleSelectedFile}
            className="sr-only"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            capture="environment"
            onChange={handleSelectedFile}
            className="sr-only"
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex-1"
            >
              <FileUp className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("ocrPage.chooseFile")}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => cameraInputRef.current?.click()}
              className="flex-1"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("ocrPage.takePhoto")}</span>
            </Button>
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] p-3 text-xs leading-relaxed text-[#8A4B12]">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">{t("previewDialog.noteTitle")}</p>
            <p>{t("previewDialog.noteBody")}</p>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
          <Link
            to="/prescription"
            onClick={onClose}
            className="inline-flex min-h-[48px] touch-manipulation items-center justify-center rounded-lg bg-[#EAF2ED] px-4 py-2 text-sm font-semibold text-[#145C46] transition-colors hover:bg-[#DCE9E1]"
          >
            {t("previewDialog.openUploadCta")}
          </Link>
        </div>
      </div>
    </dialog>
  );
}
