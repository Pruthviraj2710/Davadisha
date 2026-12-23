import {
  Building2,
  Compass,
  ExternalLink,
  Landmark,
  Loader2,
  MapPin,
  Navigation,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { PageLayout } from "@/components/layout/PageLayout";
import { EmptyStateCard } from "@/components/medicine/StatusStates";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/i18n";
import {
  buildCoordJanAushadhiMapUrl,
  buildCoordPharmaciesMapUrl,
  buildNearbyJanAushadhiMapUrl,
  buildNearbyPharmaciesMapUrl,
  type Coordinates,
  OFFICIAL_PMBJP_KENDRA_LOCATOR_URL,
} from "@/lib/pharmacyLinks";

type GeoStatus = "idle" | "loading" | "ready" | "denied" | "unavailable" | "timeout" | "unsupported";

export function PharmaciesPage() {
  const { t } = useLanguage();
  const [searchParams] = useSearchParams();
  const locationInputId = useId();
  const locationHintId = useId();
  const locationErrorId = useId();
  const searchPanelHeadingId = useId();
  const linksHeadingId = useId();
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  const medicineContext = searchParams.get("medicine")?.trim() || "";
  const hasJaContext = searchParams.get("jan_aushadhi") === "1";

  const [locationInput, setLocationInput] = useState("");
  const [submittedLocation, setSubmittedLocation] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const [geoStatus, setGeoStatus] = useState<GeoStatus>("idle");
  const [coords, setCoords] = useState<Coordinates | null>(null);

  useEffect(() => {
    document.title = t("pharmaciesPage.pageTitle");
  }, [t]);

  const handleManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = locationInput.trim().replace(/\s+/g, " ");
    if (cleaned.length < 2) {
      setInputError(t("pharmaciesPage.locationErrorMin"));
      return;
    }
    setInputError(null);
    setSubmittedLocation(cleaned);
    // Prefer manual target cleanly when user explicitly submits manual search
    setCoords(null);
    if (geoStatus === "ready") {
      setGeoStatus("idle");
    }
  };

  const handleClearManual = () => {
    setLocationInput("");
    setSubmittedLocation("");
    setInputError(null);
  };

  const handleUseGeolocation = () => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGeoStatus("unsupported");
      manualInputRef.current?.focus();
      return;
    }

    setGeoStatus("loading");
    setCoords(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
        setGeoStatus("ready");
      },
      (err) => {
        setCoords(null);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoStatus("denied");
        } else if (err.code === err.TIMEOUT) {
          setGeoStatus("timeout");
        } else {
          setGeoStatus("unavailable");
        }
        manualInputRef.current?.focus();
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  };

  const handleClearGeolocation = () => {
    setCoords(null);
    setGeoStatus("idle");
  };

  const hasCoordsTarget = Boolean(coords);
  const hasManualTarget = !hasCoordsTarget && submittedLocation.length >= 2;
  const hasActiveTarget = hasCoordsTarget || hasManualTarget;

  const pharmaciesMapUrl = coords
    ? buildCoordPharmaciesMapUrl(coords)
    : hasManualTarget
      ? buildNearbyPharmaciesMapUrl(submittedLocation)
      : null;

  const janAushadhiMapUrl = coords
    ? buildCoordJanAushadhiMapUrl(coords)
    : hasManualTarget
      ? buildNearbyJanAushadhiMapUrl(submittedLocation)
      : null;

  const geoErrorAlert = (() => {
    if (geoStatus === "denied") {
      return {
        title: t("pharmaciesPage.geoPermissionDeniedTitle"),
        body: t("pharmaciesPage.geoPermissionDeniedBody"),
      };
    }
    if (geoStatus === "timeout") {
      return {
        title: t("pharmaciesPage.geoTimeoutTitle"),
        body: t("pharmaciesPage.geoTimeoutBody"),
      };
    }
    if (geoStatus === "unavailable") {
      return {
        title: t("pharmaciesPage.geoUnavailableTitle"),
        body: t("pharmaciesPage.geoUnavailableBody"),
      };
    }
    if (geoStatus === "unsupported") {
      return {
        title: t("pharmaciesPage.geoUnavailableTitle"),
        body: t("pharmaciesPage.geoUnsupported"),
      };
    }
    return null;
  })();

  return (
    <PageLayout>
      <div className="space-y-6 sm:space-y-8">
        <header className="max-w-3xl space-y-2">
          <h1
            id="main-heading"
            tabIndex={-1}
            className="text-2xl font-bold tracking-tight text-[#172F27] sm:text-3xl"
          >
            {t("pharmaciesPage.heading")}
          </h1>
          <p className="text-sm leading-relaxed text-[#485D55] sm:text-base">{t("pharmaciesPage.subheading")}</p>
        </header>

        {/* Privacy & Direct Confirmation Notice */}
        <div className="rounded-lg border border-[#E3C8AE] bg-[#FBF4EC] px-4 py-3.5 text-xs text-[#8A4B12] sm:text-sm">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">{t("pharmaciesPage.privacyNoticeTitle")}</p>
              <p className="leading-relaxed">{t("pharmaciesPage.privacyNoticeBody")}</p>
            </div>
          </div>
        </div>

        {medicineContext && (
          <div className="rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] px-4 py-3.5 text-xs text-[#172F27] sm:text-sm">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">
                    {t("pharmaciesPage.contextMedicineTitle", { medicine: medicineContext })}
                  </p>
                  {hasJaContext && <Badge variant="emerald">{t("pharmaciesPage.contextJaBadge")}</Badge>}
                </div>
                <p className="leading-relaxed text-[#485D55]">{t("pharmaciesPage.contextMedicineBody")}</p>
              </div>
            </div>
          </div>
        )}

        {/* Prominent Manual Search + Optional Location Controls */}
        <section
          aria-labelledby={searchPanelHeadingId}
          className="rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6"
        >
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            {/* Primary Manual City, Locality, or PIN Search */}
            <div className="space-y-4 lg:col-span-7">
              <div className="space-y-1">
                <h2 id={searchPanelHeadingId} className="flex items-center gap-2 text-lg font-semibold text-[#172F27]">
                  <Search className="h-5 w-5 shrink-0 text-[#145C46]" aria-hidden="true" />
                  <span>{t("pharmaciesPage.manualCardTitle")}</span>
                </h2>
                <p className="text-sm text-[#485D55]">{t("pharmaciesPage.manualCardDesc")}</p>
              </div>

              <form onSubmit={handleManualSubmit} noValidate className="space-y-3">
                <div className="space-y-1.5">
                  <label htmlFor={locationInputId} className="block text-sm font-semibold text-[#172F27]">
                    {t("pharmaciesPage.locationLabel")}
                  </label>
                  <Input
                    ref={manualInputRef}
                    id={locationInputId}
                    name="location"
                    type="text"
                    value={locationInput}
                    onChange={(e) => {
                      setLocationInput(e.target.value);
                      if (inputError) setInputError(null);
                    }}
                    placeholder={t("pharmaciesPage.locationPlaceholder")}
                    autoComplete="off"
                    aria-invalid={inputError ? "true" : undefined}
                    aria-describedby={inputError ? `${locationHintId} ${locationErrorId}` : locationHintId}
                  />
                  <p id={locationHintId} className="text-xs text-[#485D55]">
                    {t("pharmaciesPage.locationHint")}
                  </p>
                  {inputError && (
                    <p id={locationErrorId} role="alert" className="text-xs font-semibold text-red-700">
                      {inputError}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  <Button type="submit" className="w-full sm:w-auto">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("pharmaciesPage.manualSubmit")}</span>
                  </Button>
                  {(locationInput || submittedLocation) && (
                    <Button type="button" variant="outline" onClick={handleClearManual} className="w-full sm:w-auto">
                      <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t("pharmaciesPage.clearManual")}</span>
                    </Button>
                  )}
                </div>
              </form>
            </div>

            {/* Secondary Optional Current Location */}
            <div className="space-y-4 border-t border-[#D5E0DA] pt-5 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <div className="space-y-1">
                <h3 className="flex items-center gap-2 text-base font-semibold text-[#172F27]">
                  <Compass className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                  <span>{t("pharmaciesPage.geoCardTitle")}</span>
                </h3>
                <p className="text-xs leading-relaxed text-[#485D55] sm:text-sm">
                  {t("pharmaciesPage.geoCardDesc")}
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={geoStatus === "loading"}
                  aria-busy={geoStatus === "loading"}
                  onClick={handleUseGeolocation}
                  className="w-full sm:w-auto"
                >
                  {geoStatus === "loading" ? (
                    <>
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                      <span>{t("pharmaciesPage.geoLocating")}</span>
                    </>
                  ) : (
                    <>
                      <Navigation className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                      <span>{t("pharmaciesPage.geoUseButton")}</span>
                    </>
                  )}
                </Button>

                {coords && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearGeolocation}
                    className="w-full sm:w-auto"
                  >
                    <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("pharmaciesPage.geoClearButton")}</span>
                  </Button>
                )}
              </div>

              {coords && geoStatus === "ready" && (
                <Alert variant="success" role="status">
                  <AlertTitle>{t("pharmaciesPage.resultsHeadingCoords")}</AlertTitle>
                  <AlertDescription>
                    {t("pharmaciesPage.geoReady", {
                      lat: coords.latitude.toFixed(4),
                      lng: coords.longitude.toFixed(4),
                    })}
                  </AlertDescription>
                </Alert>
              )}

              {geoErrorAlert && (
                <Alert variant="warning" role="alert">
                  <AlertTitle>{geoErrorAlert.title}</AlertTitle>
                  <AlertDescription>{geoErrorAlert.body}</AlertDescription>
                </Alert>
              )}
            </div>
          </div>
        </section>

        {/* Live polite announcement for screen readers */}
        <p className="sr-only" aria-live="polite">
          {coords
            ? t("pharmaciesPage.resultsHeadingCoords")
            : hasManualTarget
              ? t("pharmaciesPage.resultsHeading", { target: submittedLocation })
              : ""}
        </p>

        {/* Visually Distinct Store & Kendra Destinations */}
        <section aria-labelledby={linksHeadingId} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={linksHeadingId} className="text-xl font-bold tracking-tight text-[#172F27]">
              {coords
                ? t("pharmaciesPage.resultsHeadingCoords")
                : hasManualTarget
                  ? t("pharmaciesPage.resultsHeading", { target: submittedLocation })
                  : t("pharmaciesPage.officialCardTitle")}
            </h2>
            <Link
              to="/schemes"
              className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#145C46] hover:underline"
            >
              {t("nav.schemes")}
            </Link>
          </div>

          {!hasActiveTarget && (
            <EmptyStateCard
              title={t("pharmaciesPage.resultsEmptyTitle")}
              description={t("pharmaciesPage.resultsEmptyDesc")}
            />
          )}

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {/* General Retail Medical Stores */}
            {pharmaciesMapUrl && (
              <article className="flex flex-col justify-between gap-5 rounded-lg border border-[#D5E0DA] bg-white p-5 sm:p-6">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#485D55]">
                      {t("pharmaciesPage.generalStoreLabel")}
                    </span>
                    <Building2 className="h-4 w-4 shrink-0 text-[#485D55]" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold text-[#172F27]">{t("pharmaciesPage.pharmacyCardTitle")}</h3>
                  <p className="text-sm leading-relaxed text-[#485D55]">{t("pharmaciesPage.pharmacyCardDesc")}</p>
                </div>

                <a
                  href={pharmaciesMapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg border border-[#6E857D] bg-white px-4 py-2.5 text-center text-sm font-semibold text-[#172F27] transition-colors hover:border-[#145C46] hover:bg-[#EAF2ED]"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                  <span>{t("pharmaciesPage.pharmacyCardCta")}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{t("pharmaciesPage.openMapsSr")}</span>
                </a>
              </article>
            )}

            {/* Distinct Jan Aushadhi Kendra Maps Action */}
            {janAushadhiMapUrl && (
              <article className="flex flex-col justify-between gap-5 rounded-lg border border-[#B8CEC2] bg-[#EAF2ED] p-5 sm:p-6">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#145C46]">
                      {t("pharmaciesPage.janAushadhiDistinctionLabel")}
                    </span>
                    <MapPin className="h-4 w-4 shrink-0 text-[#145C46]" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold text-[#172F27]">{t("pharmaciesPage.jaCardTitle")}</h3>
                  <p className="text-sm leading-relaxed text-[#485D55]">{t("pharmaciesPage.jaCardDesc")}</p>
                </div>

                <a
                  href={janAushadhiMapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#145C46] px-4 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-[#0F4635]"
                >
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("pharmaciesPage.jaCardCta")}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{t("pharmaciesPage.openMapsSr")}</span>
                </a>
              </article>
            )}

            {/* Official PMBI Government Directory */}
            <article className="flex flex-col justify-between gap-5 rounded-lg border border-[#D5E0DA] bg-[#F6F8F5] p-5 sm:p-6">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#8A4B12]">
                    {t("pharmaciesPage.officialPortalLabel")}
                  </span>
                  <Landmark className="h-4 w-4 shrink-0 text-[#8A4B12]" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-[#172F27]">{t("pharmaciesPage.officialCardTitle")}</h3>
                <p className="text-sm leading-relaxed text-[#485D55]">{t("pharmaciesPage.officialCardDesc")}</p>
              </div>

              <a
                href={OFFICIAL_PMBJP_KENDRA_LOCATOR_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] w-full touch-manipulation items-center justify-center gap-2 rounded-lg bg-[#172F27] px-4 py-2.5 text-center text-sm font-semibold text-white transition-colors hover:bg-[#145C46]"
              >
                <Landmark className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t("pharmaciesPage.officialCardCta")}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">{t("schemesPage.opensNewTabSr")}</span>
              </a>
            </article>
          </div>

          <p className="rounded-lg border border-[#D5E0DA] bg-white px-4 py-3 text-xs leading-relaxed text-[#485D55] sm:text-sm">
            {t("pharmaciesPage.stockReminder")}
          </p>
        </section>
      </div>
    </PageLayout>
  );
}
