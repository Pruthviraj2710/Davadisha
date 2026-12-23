import { OFFICIAL_PMBJP_KENDRA_LOCATOR_URL, OFFICIAL_PMBJP_PORTAL_URL } from "@/data/schemes";

export { OFFICIAL_PMBJP_KENDRA_LOCATOR_URL, OFFICIAL_PMBJP_PORTAL_URL };

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export function buildGoogleMapsSearchUrl(query: string): string {
  const cleanQuery = query.trim().replace(/\s+/g, " ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanQuery)}`;
}

export function buildNearbyPharmaciesMapUrl(locationQuery: string): string {
  return buildGoogleMapsSearchUrl(`pharmacy medical store near ${locationQuery}`);
}

export function buildNearbyJanAushadhiMapUrl(locationQuery: string): string {
  return buildGoogleMapsSearchUrl(`Jan Aushadhi Kendra near ${locationQuery}`);
}

export function buildCoordPharmaciesMapUrl(coords: Coordinates): string {
  const lat = coords.latitude.toFixed(5);
  const lng = coords.longitude.toFixed(5);
  return buildGoogleMapsSearchUrl(`pharmacy medical store near ${lat},${lng}`);
}

export function buildCoordJanAushadhiMapUrl(coords: Coordinates): string {
  const lat = coords.latitude.toFixed(5);
  const lng = coords.longitude.toFixed(5);
  return buildGoogleMapsSearchUrl(`Jan Aushadhi Kendra near ${lat},${lng}`);
}

export function buildPharmacyFinderPath(options?: {
  medicineName?: string | null;
  janAushadhi?: boolean;
}): string {
  const params = new URLSearchParams();
  const med = options?.medicineName?.trim();
  if (med) {
    params.set("medicine", med);
  }
  if (options?.janAushadhi) {
    params.set("jan_aushadhi", "1");
  }
  const qs = params.toString();
  return qs ? `/pharmacies?${qs}` : "/pharmacies";
}
