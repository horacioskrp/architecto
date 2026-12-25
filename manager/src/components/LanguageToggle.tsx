import { MdTranslate } from "react-icons/md";
import { useTranslation } from "react-i18next";

import {
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/radix/DropdownMenu";
import { cn } from "@/lib/cn";
import { LANGUAGE_LABELS, SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/i18n";

/**
 * Sélecteur de langue (français / anglais) pour la barre latérale.
 * Persiste le choix via le détecteur i18next (localStorage).
 */
export function LanguageToggle({ className }: { className?: string }) {
  const { t, i18n } = useTranslation("common");
  const current = (SUPPORTED_LANGUAGES as readonly string[]).includes(i18n.language)
    ? (i18n.language as SupportedLanguage)
    : "fr";

  return (
    <DropdownMenu>
      <DropdownTrigger
        aria-label={t("language.change")}
        title={t("language.label")}
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-md text-sidebar-foreground outline-none transition-colors hover:bg-white/5 hover:text-white focus-visible:ring-1 focus-visible:ring-ring",
          className,
        )}
      >
        <MdTranslate className="size-5" />
      </DropdownTrigger>
      <DropdownContent side="top" align="end">
        <DropdownLabel>{t("language.label")}</DropdownLabel>
        <DropdownSeparator />
        {SUPPORTED_LANGUAGES.map((lng) => (
          <DropdownItem
            key={lng}
            onSelect={() => void i18n.changeLanguage(lng)}
            className={cn(current === lng && "font-semibold text-foreground")}
          >
            {LANGUAGE_LABELS[lng]}
          </DropdownItem>
        ))}
      </DropdownContent>
    </DropdownMenu>
  );
}
