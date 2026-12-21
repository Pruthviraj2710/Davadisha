export function Footer() {
  return (
    <footer className="mt-16 border-t border-slate-200 bg-slate-50/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="font-medium text-slate-800">
          DavaDisha — Transparent, Composition-First Medicine Discovery
        </p>
        <p className="max-w-xl leading-relaxed">
          Clinical notice: Equivalence classifications compare active ingredients, strengths, dosage forms, and
          release profiles from imported catalog records. Always confirm substitutions with a licensed pharmacist
          or prescribing physician.
        </p>
      </div>
    </footer>
  );
}
