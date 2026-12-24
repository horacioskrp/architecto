import { observer } from "mobx-react-lite";
import { Check, Monitor, Moon, Sun } from "lucide-react";

import type { Theme } from "@/stores/ThemeStore";
import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

const OPTIONS: { value: Theme; label: string; hint: string; icon: typeof Sun }[] = [
  { value: "system", label: "Système", hint: "Suit le thème du système d'exploitation", icon: Monitor },
  { value: "light", label: "Clair", hint: "Fond chaud, texte foncé", icon: Sun },
  { value: "dark", label: "Sombre", hint: "Charbon chaud, texte clair", icon: Moon },
];

export const AppearancePanel = observer(function AppearancePanel() {
  const { theme } = useStores();

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Thème
      </h3>
      <div className="flex flex-col gap-2">
        {OPTIONS.map((o) => {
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
                <span className="block text-sm font-medium text-foreground">{o.label}</span>
                <span className="block text-xs text-muted-foreground">{o.hint}</span>
              </span>
              {active && <Check className="size-4 shrink-0 text-clay" />}
            </button>
          );
        })}
      </div>
    </div>
  );
});
