import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import enAudit from "./locales/en/audit.json";
import enCommon from "./locales/en/common.json";
import enDashboard from "./locales/en/dashboard.json";
import enKnowledge from "./locales/en/knowledge.json";
import enLogin from "./locales/en/login.json";
import enMemory from "./locales/en/memory.json";
import enModels from "./locales/en/models.json";
import enNav from "./locales/en/nav.json";
import enOrgs from "./locales/en/orgs.json";
import enPermissions from "./locales/en/permissions.json";
import enProfile from "./locales/en/profile.json";
import enRoles from "./locales/en/roles.json";
import enUsage from "./locales/en/usage.json";
import enUsers from "./locales/en/users.json";
import frAudit from "./locales/fr/audit.json";
import frCommon from "./locales/fr/common.json";
import frDashboard from "./locales/fr/dashboard.json";
import frKnowledge from "./locales/fr/knowledge.json";
import frLogin from "./locales/fr/login.json";
import frMemory from "./locales/fr/memory.json";
import frModels from "./locales/fr/models.json";
import frNav from "./locales/fr/nav.json";
import frOrgs from "./locales/fr/orgs.json";
import frPermissions from "./locales/fr/permissions.json";
import frProfile from "./locales/fr/profile.json";
import frRoles from "./locales/fr/roles.json";
import frUsage from "./locales/fr/usage.json";
import frUsers from "./locales/fr/users.json";

/** Langues supportées par la console Manager (français par défaut). */
export const SUPPORTED_LANGUAGES = ["fr", "en"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** Libellés natifs, pour le sélecteur de langue. */
export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  fr: "Français",
  en: "English",
};

/** Étiquettes BCP-47 pour Intl (dates, nombres) selon la langue active. */
const LOCALE_TAGS: Record<SupportedLanguage, string> = {
  fr: "fr-FR",
  en: "en-US",
};

/** Étiquette de locale (Intl) à partir d'un code langue i18next. */
export function localeTag(lng: string): string {
  const base = lng.split("-")[0] as SupportedLanguage;
  return LOCALE_TAGS[base] ?? LOCALE_TAGS.fr;
}

/** Espaces de noms chargés (un par domaine fonctionnel). */
export const I18N_NAMESPACES = [
  "common",
  "nav",
  "login",
  "dashboard",
  "usage",
  "orgs",
  "users",
  "roles",
  "permissions",
  "knowledge",
  "memory",
  "audit",
  "profile",
  "models",
] as const;

const resources = {
  fr: {
    common: frCommon,
    nav: frNav,
    login: frLogin,
    dashboard: frDashboard,
    usage: frUsage,
    orgs: frOrgs,
    users: frUsers,
    roles: frRoles,
    permissions: frPermissions,
    knowledge: frKnowledge,
    memory: frMemory,
    audit: frAudit,
    profile: frProfile,
    models: frModels,
  },
  en: {
    common: enCommon,
    nav: enNav,
    login: enLogin,
    dashboard: enDashboard,
    usage: enUsage,
    orgs: enOrgs,
    users: enUsers,
    roles: enRoles,
    permissions: enPermissions,
    knowledge: enKnowledge,
    memory: enMemory,
    audit: enAudit,
    profile: enProfile,
    models: enModels,
  },
} as const;

export const LANGUAGE_STORAGE_KEY = "architecto-manager-language";

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    ns: I18N_NAMESPACES,
    defaultNS: "common",
    fallbackLng: "fr",
    supportedLngs: SUPPORTED_LANGUAGES,
    nonExplicitSupportedLngs: true, // « en-US » → « en »
    interpolation: { escapeValue: false }, // React échappe déjà
    detection: {
      order: ["localStorage", "navigator"],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: ["localStorage"],
    },
  });

/** Garde l'attribut <html lang> aligné sur la langue active (a11y / SEO). */
function syncHtmlLang(lng: string): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lng.split("-")[0];
  }
}
syncHtmlLang(i18n.language || "fr");
i18n.on("languageChanged", syncHtmlLang);

export default i18n;
