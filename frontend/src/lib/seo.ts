import { useEffect } from "react";
import { useLocation } from "react-router-dom";

import { useLanguage } from "@/i18n";

interface RouteSeoSpec {
  title: string;
  description: string;
  noIndex: boolean;
}

const OG_LOCALE_BY_LANG = {
  en: "en_IN",
  hi: "hi_IN",
  mr: "mr_IN",
} as const;

function upsertMetaTag(attribute: "name" | "property", key: string, content: string): void {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

export function RouteSeoManager() {
  const location = useLocation();
  const { locale, t } = useLanguage();

  useEffect(() => {
    const pathname = location.pathname;

    const spec: RouteSeoSpec = (() => {
      if (pathname === "/search") {
        return {
          title: t("seo.searchTitle"),
          description: t("seo.searchDesc"),
          noIndex: false,
        };
      }
      if (/^\/medicines\/[^/]+\/compare$/.test(pathname)) {
        return {
          title: t("seo.compareTitle"),
          description: t("seo.compareDesc"),
          noIndex: false,
        };
      }
      if (/^\/medicines\/[^/]+$/.test(pathname)) {
        return {
          title: t("seo.detailsTitle"),
          description: t("seo.detailsDesc"),
          noIndex: false,
        };
      }
      if (pathname === "/pharmacies") {
        return {
          title: t("seo.pharmaciesTitle"),
          description: t("seo.pharmaciesDesc"),
          noIndex: false,
        };
      }
      if (pathname === "/schemes") {
        return {
          title: t("seo.schemesTitle"),
          description: t("seo.schemesDesc"),
          noIndex: false,
        };
      }
      if (pathname === "/prescription") {
        return {
          title: t("seo.prescriptionTitle"),
          description: t("seo.prescriptionDesc"),
          noIndex: false,
        };
      }
      if (pathname === "/savings") {
        return {
          title: t("seo.savingsTitle"),
          description: t("seo.savingsDesc"),
          noIndex: true,
        };
      }
      if (pathname === "/login") {
        return {
          title: t("seo.loginTitle"),
          description: t("seo.loginDesc"),
          noIndex: true,
        };
      }
      if (pathname === "/admin") {
        return {
          title: t("seo.adminTitle"),
          description: t("seo.adminDesc"),
          noIndex: true,
        };
      }
      return {
        title: t("seo.homeTitle"),
        description: t("seo.homeDesc"),
        noIndex: false,
      };
    })();

    document.title = spec.title;
    upsertMetaTag("name", "description", spec.description);
    upsertMetaTag("name", "robots", spec.noIndex ? "noindex, nofollow" : "index, follow");
    upsertMetaTag("property", "og:title", spec.title);
    upsertMetaTag("property", "og:description", spec.description);
    upsertMetaTag("property", "og:locale", OG_LOCALE_BY_LANG[locale]);
    upsertMetaTag("name", "twitter:title", spec.title);
    upsertMetaTag("name", "twitter:description", spec.description);
  }, [location.pathname, locale, t]);

  return null;
}
