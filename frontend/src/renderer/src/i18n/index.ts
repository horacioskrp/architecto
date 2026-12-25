import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";

import enAuth from "./locales/en/auth.json";
import enChat from "./locales/en/chat.json";
import enCommon from "./locales/en/common.json";
import enErrors from "./locales/en/errors.json";
import enLayout from "./locales/en/layout.json";
import enSettings from "./locales/en/settings.json";
import frAuth from "./locales/fr/auth.json";
import frChat from "./locales/fr/chat.json";
import frCommon from "./locales/fr/common.json";
import frErrors from "./locales/fr/errors.json";
import frLayout from "./locales/fr/layout.json";
import frSettings from "./locales/fr/settings.json";

/** Langues supportées par le client Architecto (français par défaut). */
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
export const I18N_NAMESPACES = ["common", "auth", "chat", "layout", "settings", "errors"] as const;

const resources = {
  fr: {
    common: frCommon,
    auth: frAuth,
    chat: frChat,
    layout: frLayout,
    settings: frSettings,
    errors: frErrors,
  },
  en: {
    common: enCommon,
    auth: enAuth,
    chat: enChat,
    layout: enLayout,
    settings: enSettings,
    errors: enErrors,
  },
} as const;

export const LANGUAGE_STORAGE_KEY = "architecto-client-language";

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

/** Garde l'attribut <html lang> aligné sur la langue active (a11y). */
function syncHtmlLang(lng: string): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lng.split("-")[0];
  }
}
syncHtmlLang(i18n.language || "fr");
i18n.on("languageChanged", syncHtmlLang);

export default i18n;
