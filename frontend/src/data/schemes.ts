import type { TranslationKey } from "@/i18n/en";

export const OFFICIAL_PMBJP_PORTAL_URL = "https://janaushadhi.gov.in/";
export const OFFICIAL_PMBJP_KENDRA_LOCATOR_URL = "https://janaushadhi.gov.in/locate-kendra";
export const OFFICIAL_NHA_PORTAL_URL = "https://nha.gov.in/";
export const OFFICIAL_PMJAY_BENEFICIARY_URL = "https://beneficiary.nha.gov.in/";

export interface SchemeLink {
  labelKey: TranslationKey;
  href: string;
  domainLabel: string;
}

export interface GovernmentScheme {
  id: "pmbjp" | "pmjay";
  shortCode: string;
  nameKey: TranslationKey;
  subtitleKey: TranslationKey;
  agencyKey: TranslationKey;
  purposeKey: TranslationKey;
  benefitKeys: readonly TranslationKey[];
  eligibilityKeys: readonly TranslationKey[];
  limitationKeys: readonly TranslationKey[];
  accessStepKeys: readonly TranslationKey[];
  primaryAction: SchemeLink;
  officialSources: readonly SchemeLink[];
  helplineNumber: string;
  helplineHoursKey: TranslationKey;
}

export const GOVERNMENT_SCHEMES: readonly GovernmentScheme[] = [
  {
    id: "pmbjp",
    shortCode: "PMBJP",
    nameKey: "schemesPage.pmbjp.name",
    subtitleKey: "schemesPage.pmbjp.subtitle",
    agencyKey: "schemesPage.pmbjp.agency",
    purposeKey: "schemesPage.pmbjp.purpose",
    benefitKeys: [
      "schemesPage.pmbjp.benefit1",
      "schemesPage.pmbjp.benefit2",
      "schemesPage.pmbjp.benefit3",
    ],
    eligibilityKeys: [
      "schemesPage.pmbjp.eligibility1",
      "schemesPage.pmbjp.eligibility2",
    ],
    limitationKeys: [
      "schemesPage.pmbjp.limitation1",
      "schemesPage.pmbjp.limitation2",
      "schemesPage.pmbjp.limitation3",
    ],
    accessStepKeys: [
      "schemesPage.pmbjp.access1",
      "schemesPage.pmbjp.access2",
      "schemesPage.pmbjp.access3",
    ],
    primaryAction: {
      labelKey: "schemesPage.pmbjp.kendraLocatorCta",
      href: OFFICIAL_PMBJP_KENDRA_LOCATOR_URL,
      domainLabel: "janaushadhi.gov.in",
    },
    officialSources: [
      {
        labelKey: "schemesPage.pmbjp.portalLinkLabel",
        href: OFFICIAL_PMBJP_PORTAL_URL,
        domainLabel: "janaushadhi.gov.in",
      },
      {
        labelKey: "schemesPage.pmbjp.kendraLinkLabel",
        href: OFFICIAL_PMBJP_KENDRA_LOCATOR_URL,
        domainLabel: "janaushadhi.gov.in/locate-kendra",
      },
    ],
    helplineNumber: "1800-180-8080",
    helplineHoursKey: "schemesPage.pmbjp.helplineNote",
  },
  {
    id: "pmjay",
    shortCode: "AB PM-JAY",
    nameKey: "schemesPage.pmjay.name",
    subtitleKey: "schemesPage.pmjay.subtitle",
    agencyKey: "schemesPage.pmjay.agency",
    purposeKey: "schemesPage.pmjay.purpose",
    benefitKeys: [
      "schemesPage.pmjay.benefit1",
      "schemesPage.pmjay.benefit2",
      "schemesPage.pmjay.benefit3",
    ],
    eligibilityKeys: [
      "schemesPage.pmjay.eligibility1",
      "schemesPage.pmjay.eligibility2",
      "schemesPage.pmjay.eligibility3",
    ],
    limitationKeys: [
      "schemesPage.pmjay.limitation1",
      "schemesPage.pmjay.limitation2",
      "schemesPage.pmjay.limitation3",
    ],
    accessStepKeys: [
      "schemesPage.pmjay.access1",
      "schemesPage.pmjay.access2",
      "schemesPage.pmjay.access3",
    ],
    primaryAction: {
      labelKey: "schemesPage.pmjay.beneficiaryCta",
      href: OFFICIAL_PMJAY_BENEFICIARY_URL,
      domainLabel: "beneficiary.nha.gov.in",
    },
    officialSources: [
      {
        labelKey: "schemesPage.pmjay.beneficiaryLinkLabel",
        href: OFFICIAL_PMJAY_BENEFICIARY_URL,
        domainLabel: "beneficiary.nha.gov.in",
      },
      {
        labelKey: "schemesPage.pmjay.nhaLinkLabel",
        href: OFFICIAL_NHA_PORTAL_URL,
        domainLabel: "nha.gov.in",
      },
    ],
    helplineNumber: "14555",
    helplineHoursKey: "schemesPage.pmjay.helplineNote",
  },
] as const;
