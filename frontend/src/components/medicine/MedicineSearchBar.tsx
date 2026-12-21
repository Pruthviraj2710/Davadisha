import { Search } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useId, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface MedicineSearchBarProps {
  initialQuery?: string;
  label?: string;
  placeholder?: string;
  buttonLabel?: string;
  onSearch?: (query: string) => void;
}

export function MedicineSearchBar({
  initialQuery = "",
  label = "Search by medicine brand name or active ingredient",
  placeholder = "e.g. Dolo 650, Augmentin 625, Paracetamol...",
  buttonLabel = "Search Medicines",
  onSearch,
}: MedicineSearchBarProps) {
  const inputId = useId();
  const helpId = useId();
  const [value, setValue] = useState(initialQuery);
  const [validationError, setValidationError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setValidationError("Please enter a medicine brand name or active ingredient to search.");
      return;
    }
    setValidationError(null);
    if (onSearch) {
      onSearch(trimmed);
    } else {
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  };

  return (
    <search>
      <form onSubmit={handleSubmit} noValidate className="space-y-2">
        <label htmlFor={inputId} className="block text-sm font-medium text-slate-800">
          {label}
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <Input
              id={inputId}
              name="q"
              type="search"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                if (validationError) setValidationError(null);
              }}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              aria-invalid={validationError ? "true" : undefined}
              aria-describedby={validationError ? `${helpId}-err` : helpId}
              className="pl-10"
            />
          </div>
          <Button type="submit" size="lg" className="shrink-0">
            {buttonLabel}
          </Button>
        </div>
        <p id={helpId} className="text-xs text-slate-600">
          Compare verified Jan Aushadhi and generic formulations by exact active ingredient, strength, and dosage form.
        </p>
        {validationError && (
          <p id={`${helpId}-err`} role="alert" className="text-xs font-medium text-red-700">
            {validationError}
          </p>
        )}
      </form>
    </search>
  );
}
