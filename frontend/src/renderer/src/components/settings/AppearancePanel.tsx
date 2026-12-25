import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { Check, Languages, Monitor, Moon, Sun } from "lucide-react";

import type { Theme } from "@/stores/ThemeStore";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";
import { LANGUAGE_LABELS, SUPPORTED_LANGUAGES, type SupportedLanguage } from "@/i18n";

const THEME_META: { value: Theme; icon: typeof Sun }[] = [
  { value: "system", icon: Monitor },
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
];

export const AppearancePanel = observer(function AppearancePanel() {
  const { t, i18n } = useTranslation("settings");
  const { theme } = useStores();
  const currentLang = (i18n.language.split("-")[0] as SupportedLanguage) ?? "fr";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("appearance.theme")}
        </h3>
        <div className="flex flex-col gap-2">
          {THEME_META.map((o) => {
            const active = theme.theme === o.value;
            const Icon = o.icon;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => theme.setTheme(o.value)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
                  active
                    ? "border-clay bg-clay/10"
                    : "border-border hover:border-muted-foreground/40 hover:bg-accent",
                )}
              >
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-lg",
                    active ? "bg-clay text-clay-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">
                    {t(`appearance.themes.${o.value}.label`)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(`appearance.themes.${o.value}.hint`)}
                  </span>
                </span>
                {active && <Check className="size-4 shrink-0 text-clay" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("language.label", { ns: "common" })}
        </h3>
        <div className="flex flex-col gap-2">
          {SUPPORTED_LANGUAGES.map((lng) => {
            const active = currentLang === lng;
            return (
              <button
                key={lng}
                type="button"
                onClick={() => void i18n.changeLanguage(lng)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
                  active
                    ? "border-clay bg-clay/10"
                    : "border-border hover:border-muted-foreground/40 hover:bg-accent",
                )}
              >
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-lg",
                    active ? "bg-clay text-clay-foreground" : "bg-muted text-muted-foreground",
                  )}
                >
                  <Languages className="size-4" />
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium text-foreground">
                  {LANGUAGE_LABELS[lng]}
                </span>
                {active && <Check className="size-4 shrink-0 text-clay" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
