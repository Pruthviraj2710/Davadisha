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
  const [allowSuggest, setAllowSuggest] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastInitialQueryRef = useRef(initialQuery);
  const listboxId = useId();
  const navigate = useNavigate();

  const resolvedLabel = label ?? t("searchBar.defaultLabel");
  const resolvedPlaceholder = placeholder ?? t("searchBar.defaultPlaceholder");
  const resolvedButtonLabel = buttonLabel ?? t("searchBar.defaultButton");

  useEffect(() => {
    if (initialQuery !== lastInitialQueryRef.current) {
      lastInitialQueryRef.current = initialQuery;
      setAllowSuggest(false);
      setValue(initialQuery);
      setIsOpen(false);
      setActiveIndex(-1);
    }
  }, [initialQuery]);

  useEffect(() => {
    const trimmed = value.trim();
    abortControllerRef.current?.abort();

    if (!allowSuggest) {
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
          setIsOpen(document.activeElement === inputRef.current);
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
  }, [value, allowSuggest]);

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

  useEffect(() => {
    if (!showDropdown || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, showDropdown]);

  const triggerSearch = (searchQuery: string) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setValidationError(t("searchBar.emptyValidation"));
      return;
    }
    abortControllerRef.current?.abort();
    setAllowSuggest(false);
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
    setAllowSuggest(false);
    setValue(item.name);
    setIsOpen(false);
    setActiveIndex(-1);
    setValidationError(null);
    navigate(`/medicines/${item.id}`);
  };

  const handleSelectSpelling = (hint: SpellingSuggestionItem) => {
    setAllowSuggest(false);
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
        return { label: t("searchBar.matchExact"), cls: "bg-[#EAF2ED] text-[#145C46] border-[#B8CEC2]" };
      case "prefix":
        return { label: t("searchBar.matchPrefix"), cls: "bg-[#F6F8F5] text-[#172F27] border-[#D5E0DA]" };
      case "substring":
        return { label: t("searchBar.matchSubstring"), cls: "bg-[#F6F8F5] text-[#485D55] border-[#D5E0DA]" };
      case "fuzzy":
        return { label: t("searchBar.matchFuzzy"), cls: "bg-[#FBF4EC] text-[#8A4B12] border-[#E3C8AE]" };
    }
  };

  const activeOptionId =
    showDropdown && activeIndex >= 0 && selectableOptions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <search ref={containerRef}>
      <form onSubmit={handleSubmit} noValidate className="space-y-2">
        <label htmlFor={inputId} className="block text-sm font-semibold text-[#172F27]">
          {resolvedLabel}
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#485D55]"
              aria-hidden="true"
            />
            <Input
              ref={inputRef}
              id={inputId}
              name="q"
              type="search"
              value={value}
              onChange={(event) => {
                setAllowSuggest(true);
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
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#145C46]"
                aria-hidden="true"
              />
            )}

            {showDropdown && (
              <div
                id={listboxId}
                role="listbox"
                aria-label={t("searchBar.suggestionsAria")}
                className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-[min(60dvh,24rem)] overflow-y-auto overscroll-contain rounded-lg border border-[#C6D8CE] bg-white shadow-lg"
              >
                {loadingSuggestions && suggestions.length === 0 && didYouMean.length === 0 && (
                  <div className="space-y-2.5 p-4" aria-busy="true">
                    <div className="flex items-center gap-2 text-sm text-[#485D55]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#145C46]" aria-hidden="true" />
                      <span>{t("searchBar.loadingSuggestions")}</span>
                    </div>
                    <div className="space-y-2">
                      <div className="h-4 w-3/5 animate-pulse rounded bg-[#EAF2ED]" aria-hidden="true" />
                      <div className="h-3 w-4/5 animate-pulse rounded bg-[#F6F8F5]" aria-hidden="true" />
                    </div>
                  </div>
                )}

                {suggestions.length > 0 && (
                  <div>
                    <div className="border-b border-[#D5E0DA] bg-[#F6F8F5] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#485D55]">
                      {t("searchBar.matchingMedicines")}
                    </div>
                    <ul role="none" className="divide-y divide-[#D5E0DA]/70">
                      {suggestions.map((item, idx) => {
                        const isActive = idx === activeIndex;
                        const badge = matchBadgeMeta(item.match_type);
                        return (
                          <li key={item.id} role="presentation">
                            <button
                              ref={(el) => {
                                optionRefs.current[idx] = el;
                              }}
                              id={`${listboxId}-opt-${idx}`}
                              role="option"
                              aria-selected={isActive}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onPointerEnter={(e) => {
                                if (e.pointerType === "mouse") {
                                  setActiveIndex(idx);
                                }
                              }}
                              onClick={() => handleSelectMedicine(item)}
                              className={`flex min-h-[52px] w-full touch-manipulation flex-col gap-1 px-4 py-2.5 text-left transition-colors ${
                                isActive ? "bg-[#EAF2ED]" : "hover:bg-[#F6F8F5] active:bg-[#EAF2ED]"
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <span className="break-words text-sm font-semibold text-[#172F27] sm:text-[15px]">
                                    {item.name}
                                  </span>
                                  {item.dosage_form && (
                                    <span className="ml-2 text-xs font-normal text-[#485D55]">
                                      {item.dosage_form}
                                    </span>
                                  )}
                                </div>
                                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                  {item.strength && (
                                    <span className="tabular-nums rounded-md border border-[#C6D8CE] bg-[#EAF2ED] px-2 py-0.5 text-xs font-semibold text-[#145C46]">
                                      {item.strength}
                                    </span>
                                  )}
                                  <span className={`rounded border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                                    {badge.label}
                                  </span>
                                </div>
                              </div>
                              {item.composition && (
                                <p className="line-clamp-2 break-words text-xs leading-relaxed text-[#485D55]">
                                  {item.composition}
                                </p>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {didYouMean.length > 0 && (
                  <div className="border-t border-[#E3C8AE] bg-[#FBF4EC] px-4 py-3">
                    <p className="text-xs font-semibold text-[#8A4B12]">{t("searchBar.didYouMean")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {didYouMean.map((hint, offset) => {
                        const idx = suggestions.length + offset;
                        const isActive = idx === activeIndex;
                        return (
                          <button
                            key={`${hint.kind}-${hint.text}`}
                            ref={(el) => {
                              optionRefs.current[idx] = el;
                            }}
                            id={`${listboxId}-opt-${idx}`}
                            role="option"
                            aria-selected={isActive}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onPointerEnter={(e) => {
                              if (e.pointerType === "mouse") {
                                setActiveIndex(idx);
                              }
                            }}
                            onClick={() => handleSelectSpelling(hint)}
                            className={`inline-flex min-h-[44px] touch-manipulation items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              isActive
                                ? "border-[#145C46] bg-[#EAF2ED] text-[#145C46] ring-2 ring-[#145C46]/25"
                                : "border-[#E3C8AE] bg-white text-[#145C46] hover:border-[#145C46] hover:bg-[#EAF2ED] active:bg-[#EAF2ED]"
                            }`}
                          >
                            <span>{hint.label}</span>
                            <span className="rounded bg-[#F6F8F5] px-1.5 py-0.5 text-[10px] font-medium text-[#485D55]">
                              {hint.kind === "ingredient" ? t("searchBar.kindIngredient") : t("searchBar.kindBrand")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#8A4B12]">
                      {t("searchBar.spellingSafetyNote")}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D5E0DA] bg-[#F6F8F5] px-4 py-1.5">
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => triggerSearch(value)}
                    className="inline-flex min-h-[48px] touch-manipulation items-center text-left text-xs font-semibold text-[#145C46] hover:underline"
                  >
                    {t("searchBar.searchAllFor", { query: value.trim() })}
                  </button>
                  <span className="hidden text-[11px] text-[#485D55] sm:inline">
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
        <p id={helpId} className="text-xs text-[#485D55]">
          {t("searchBar.helpText")}
        </p>
        {validationError && (
          <p id={`${helpId}-err`} role="alert" className="text-xs font-semibold text-red-700">
            {validationError}
          </p>
        )}
      </form>
    </search>
  );
}
