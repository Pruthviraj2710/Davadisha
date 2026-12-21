import { Loader2, Search } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/i18n";
import { fetchMedicineSuggestions } from "@/lib/api";
import type { MedicineSuggestionItem, SpellingSuggestionItem } from "@/types/medicine";

interface MedicineSearchBarProps {
  initialQuery?: string;
  label?: string;
  placeholder?: string;
  buttonLabel?: string;
  onSearch?: (query: string) => void;
}

export function MedicineSearchBar({
  initialQuery = "",
  label,
  placeholder,
  buttonLabel,
  onSearch,
}: MedicineSearchBarProps) {
  const { t } = useLanguage();
  const inputId = useId();
  const helpId = useId();
  const [value, setValue] = useState(initialQuery);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<MedicineSuggestionItem[]>([]);
  const [didYouMean, setDidYouMean] = useState<SpellingSuggestionItem[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const skipNextFetchRef = useRef(Boolean(initialQuery.trim()));
  const lastInitialQueryRef = useRef(initialQuery);
  const listboxId = useId();
  const navigate = useNavigate();

  const resolvedLabel = label ?? t("searchBar.defaultLabel");
  const resolvedPlaceholder = placeholder ?? t("searchBar.defaultPlaceholder");
  const resolvedButtonLabel = buttonLabel ?? t("searchBar.defaultButton");

  useEffect(() => {
    if (initialQuery !== lastInitialQueryRef.current) {
      lastInitialQueryRef.current = initialQuery;
      skipNextFetchRef.current = true;
      setValue(initialQuery);
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }, [initialQuery]);

  useEffect(() => {
    const trimmed = value.trim();
    abortControllerRef.current?.abort();

    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      setLoadingSuggestions(false);
      return;
    }

    if (trimmed.length < 2) {
      setSuggestions([]);
      setDidYouMean([]);
      setLoadingSuggestions(false);
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setLoadingSuggestions(true);
      setIsOpen(true);

      fetchMedicineSuggestions(trimmed, 8, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setSuggestions(res.suggestions.slice(0, 8));
          setDidYouMean(res.did_you_mean ?? []);
          setActiveIndex(-1);
          setIsOpen(true);
          setLoadingSuggestions(false);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          if (err instanceof DOMException && err.name === "AbortError") return;
          setSuggestions([]);
          setDidYouMean([]);
          setLoadingSuggestions(false);
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      abortControllerRef.current?.abort();
    };
  }, [value]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  const selectableOptions = useMemo(() => {
    return [
      ...suggestions.map((item) => ({ kind: "medicine" as const, item })),
      ...didYouMean.map((hint) => ({ kind: "spelling" as const, hint })),
    ];
  }, [suggestions, didYouMean]);

  const showDropdown =
    isOpen && value.trim().length >= 2 && (loadingSuggestions || suggestions.length > 0 || didYouMean.length > 0);

  const triggerSearch = (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setValidationError(t("searchBar.emptyValidation"));
      return;
    }
    abortControllerRef.current?.abort();
    skipNextFetchRef.current = true;
    setIsOpen(false);
    setActiveIndex(-1);
    setValidationError(null);
    if (onSearch) {
      onSearch(trimmed);
    } else {
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleSelectMedicine = (item: MedicineSuggestionItem) => {
    abortControllerRef.current?.abort();
    skipNextFetchRef.current = true;
    setValue(item.name);
    setIsOpen(false);
    setActiveIndex(-1);
    setValidationError(null);
    navigate(`/medicines/${item.id}`);
  };

  const handleSelectSpelling = (hint: SpellingSuggestionItem) => {
    skipNextFetchRef.current = true;
    setValue(hint.label);
    triggerSearch(hint.text);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    triggerSearch(value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && event.nativeEvent.isComposing) {
      event.preventDefault();
      return;
    }

    if (event.key === "ArrowDown") {
      if (selectableOptions.length === 0) return;
      event.preventDefault();
      if (!showDropdown) {
        setIsOpen(true);
        setActiveIndex(0);
      } else {
        setActiveIndex((prev) => (prev + 1) % selectableOptions.length);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      if (selectableOptions.length === 0) return;
      event.preventDefault();
      if (!showDropdown) {
        setIsOpen(true);
        setActiveIndex(selectableOptions.length - 1);
      } else {
        setActiveIndex((prev) => (prev <= 0 ? selectableOptions.length - 1 : prev - 1));
      }
      return;
    }

    if (event.key === "Escape") {
      if (isOpen) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (event.key === "Enter" && showDropdown && activeIndex >= 0 && selectableOptions[activeIndex]) {
      event.preventDefault();
      const chosen = selectableOptions[activeIndex];
      if (chosen.kind === "medicine") {
        handleSelectMedicine(chosen.item);
      } else {
        handleSelectSpelling(chosen.hint);
      }
    }
  };

  const matchBadgeMeta = (matchType: MedicineSuggestionItem["match_type"]) => {
    switch (matchType) {
      case "exact":
        return { label: t("searchBar.matchExact"), cls: "bg-teal-50 text-teal-800 border-teal-200" };
      case "prefix":
        return { label: t("searchBar.matchPrefix"), cls: "bg-slate-100 text-slate-700 border-slate-200" };
      case "substring":
        return { label: t("searchBar.matchSubstring"), cls: "bg-slate-100 text-slate-700 border-slate-200" };
      case "fuzzy":
        return { label: t("searchBar.matchFuzzy"), cls: "bg-amber-50 text-amber-900 border-amber-200" };
    }
  };

  const activeOptionId =
    showDropdown && activeIndex >= 0 && selectableOptions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <search ref={containerRef}>
      <form onSubmit={handleSubmit} noValidate className="space-y-2">
        <label htmlFor={inputId} className="block text-sm font-medium text-slate-800">
          {resolvedLabel}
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
              onFocus={() => {
                if (value.trim().length >= 2 && (suggestions.length > 0 || didYouMean.length > 0)) {
                  setIsOpen(true);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={resolvedPlaceholder}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showDropdown}
              aria-controls={showDropdown ? listboxId : undefined}
              aria-activedescendant={activeOptionId}
              aria-invalid={validationError ? "true" : undefined}
              aria-describedby={validationError ? `${helpId}-err` : helpId}
              className="pl-10 pr-9"
            />
            {loadingSuggestions && (
              <Loader2
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-teal-700"
                aria-hidden="true"
              />
            )}

            {showDropdown && (
              <div
                id={listboxId}
                role="listbox"
                aria-label={t("searchBar.suggestionsAria")}
                className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-[26rem] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"
              >
                {loadingSuggestions && suggestions.length === 0 && didYouMean.length === 0 && (
                  <div className="flex items-center gap-2 px-4 py-3 text-sm text-slate-600">
                    <Loader2 className="h-4 w-4 animate-spin text-teal-700" aria-hidden="true" />
                    <span>{t("searchBar.loadingSuggestions")}</span>
                  </div>
                )}

                {suggestions.length > 0 && (
                  <ul className="divide-y divide-slate-100">
                    {suggestions.map((item, idx) => {
                      const isActive = idx === activeIndex;
                      const badge = matchBadgeMeta(item.match_type);
                      return (
                        <li
                          key={item.id}
                          id={`${listboxId}-opt-${idx}`}
                          role="option"
                          aria-selected={isActive}
                        >
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => handleSelectMedicine(item)}
                            className={`flex min-h-[44px] w-full flex-col gap-1 px-4 py-2.5 text-left transition ${
                              isActive ? "bg-teal-50/90" : "hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">{item.name}</span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {item.strength && (
                                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                                    {item.strength}
                                  </span>
                                )}
                                <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </div>
                            </div>
                            {item.composition && (
                              <p className="line-clamp-1 text-xs text-slate-600">{item.composition}</p>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {didYouMean.length > 0 && (
                  <div className="border-t border-amber-100 bg-amber-50/70 px-4 py-3">
                    <p className="text-xs font-semibold text-amber-950">{t("searchBar.didYouMean")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {didYouMean.map((hint, offset) => {
                        const idx = suggestions.length + offset;
                        const isActive = idx === activeIndex;
                        return (
                          <button
                            key={`${hint.kind}-${hint.text}`}
                            id={`${listboxId}-opt-${idx}`}
                            role="option"
                            aria-selected={isActive}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => handleSelectSpelling(hint)}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                              isActive
                                ? "border-teal-700 bg-teal-50 text-teal-900 ring-2 ring-teal-600/30"
                                : "border-amber-300 bg-white text-teal-800 hover:border-teal-600 hover:bg-teal-50"
                            }`}
                          >
                            <span>{hint.label}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                              {hint.kind === "ingredient" ? t("searchBar.kindIngredient") : t("searchBar.kindBrand")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-amber-900">
                      {t("searchBar.spellingSafetyNote")}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/90 px-4 py-2">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => triggerSearch(value)}
                    className="inline-flex min-h-[44px] items-center text-xs font-semibold text-teal-800 hover:underline"
                  >
                    {t("searchBar.searchAllFor", { query: value.trim() })}
                  </button>
                  <span className="hidden text-[11px] text-slate-500 sm:inline">
                    {t("searchBar.keyboardHint")}
                  </span>
                </div>
              </div>
            )}
          </div>
          <Button type="submit" size="lg" className="shrink-0">
            {resolvedButtonLabel}
          </Button>
        </div>
        <p className="sr-only" aria-live="polite">
          {!loadingSuggestions && showDropdown
            ? t("searchBar.resultsAnnounce", { count: suggestions.length })
            : ""}
        </p>
        <p id={helpId} className="text-xs text-slate-600">
          {t("searchBar.helpText")}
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
