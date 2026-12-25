import { useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { Check, FolderGit2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";

/**
 * Sélecteur de projet du composer : saisie libre (on peut créer un nouveau slug)
 * assortie des projets existants (mémoire) en suggestions — évite les fautes de
 * frappe qui créeraient une portée mémoire fantôme.
 */
export const ProjectPicker = observer(function ProjectPicker() {
  const { t } = useTranslation("chat");
  const { chat, projects } = useStores();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const value = chat.project;
  const suggestions = projects.match(value);
  // Nouveau projet si la saisie est non vide et ne correspond à aucun slug connu.
  const isNew = value.trim() !== "" && projects.loaded && !projects.exists(value);

  // Fermeture au clic extérieur.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function openPicker(): void {
    setOpen(true);
    void projects.load(); // charge la liste à la première ouverture
  }

  function pick(slug: string): void {
    chat.setProject(slug);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative">
      <label
        className="group flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs text-muted-foreground transition-colors focus-within:text-foreground hover:text-foreground"
        title={t("project.title")}
      >
        <FolderGit2 className="size-3.5 shrink-0" />
        <input
          value={value}
          onChange={(e) => chat.setProject(e.target.value)}
          onFocus={openPicker}
          placeholder={t("project.placeholder")}
          aria-label={t("project.aria")}
          aria-expanded={open}
          role="combobox"
          aria-autocomplete="list"
          className="w-24 min-w-0 bg-transparent placeholder:text-muted-foreground/60 focus:w-40 focus:outline-none"
        />
      </label>

      {open && (projects.projects.length > 0 || isNew) && (
        <div className="absolute bottom-full left-0 z-10 mb-1 max-h-56 w-56 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-lg scrollbar-thin">
          {isNew && (
            <div className="px-2.5 py-1.5 text-[11px] text-muted-foreground">
              {t("project.new")} <span className="font-medium text-foreground">{value.trim()}</span>
            </div>
          )}
          {suggestions.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => pick(p.slug)}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent",
                p.slug === value ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="shrink-0 text-[11px] text-muted-foreground/70">
                {p.decision_count}
              </span>
              {p.slug === value && <Check className="size-3.5 shrink-0 text-foreground" />}
            </button>
          ))}
          {suggestions.length === 0 && !isNew && (
            <div className="px-2.5 py-1.5 text-[11px] text-muted-foreground">
              {t("project.empty")}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
