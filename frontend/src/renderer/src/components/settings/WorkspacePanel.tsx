import { useEffect, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { FolderOpen, FolderX, History, ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";
import { useStores } from "@/stores/context";
import { localeTag } from "@/i18n";

// Panneau « Espace de travail » : associe un dossier local au projet de la
// conversation courante, règle la confiance (« toujours autoriser »), la denylist
// additionnelle, et affiche le journal d'activité fichier. L'exécution réelle
// vit dans le main process (confinée à la racine) ; ce panneau ne fait que piloter.

function formatWhen(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale);
}

export const WorkspacePanel = observer(function WorkspacePanel() {
  const { t, i18n } = useTranslation("settings");
  const locale = localeTag(i18n.language);
  const opLabel = (op: "write" | "edit" | "delete"): string => t(`workspace.op.${op}`);
  const { chat, workspace } = useStores();
  const slug = chat.project;

  const [denyInput, setDenyInput] = useState("");
  const [savedDeny, setSavedDeny] = useState(false);

  useEffect(() => {
    if (!slug) return;
    void workspace.refresh(slug);
    void workspace.loadActivity(30);
  }, [slug, workspace]);

  // Synchronise le champ denylist avec l'état chargé pour ce projet.
  useEffect(() => {
    setDenyInput(workspace.denyFor(slug).join(", "));
  }, [slug, workspace, workspace.deny[slug]]);

  if (!workspace.available) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {t("workspace.desktopOnly")}
      </p>
    );
  }

  if (!slug) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {t("workspace.noProject")}
      </p>
    );
  }

  const root = workspace.rootFor(slug);
  const trusted = workspace.isTrusted(slug);
  const activity = workspace.activity.filter((a) => a.slug === slug);

  const saveDeny = async () => {
    const segments = denyInput.split(/[\n,]+/).map((s) => s.trim());
    await workspace.setDeny(slug, segments);
    setSavedDeny(true);
    setTimeout(() => setSavedDeny(false), 1500);
  };

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {t("workspace.projectLabel")}{" "}
        <span className="font-medium text-foreground">{slug}</span>. {t("workspace.intro")}
      </p>

      {/* Dossier associé */}
      <section className="rounded-xl border border-border p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <FolderOpen className="size-4" /> {t("workspace.folder")}
        </h3>
        {root ? (
          <>
            <p className="mt-2 break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs text-foreground">
              {root}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void workspace.choose(slug)}
                className="rounded-lg border border-border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
              >
                {t("workspace.changeFolder")}
              </button>
              <button
                type="button"
                onClick={() => void workspace.clear(slug)}
                className="flex items-center gap-1.5 rounded-lg border border-destructive/30 px-3 py-1.5 text-sm text-destructive transition-colors hover:bg-destructive/10"
              >
                <FolderX className="size-4" /> {t("workspace.cutAccess")}
              </button>
            </div>
          </>
        ) : (
          <div className="mt-2">
            <p className="text-sm text-muted-foreground">
              {t("workspace.noFolder")}
            </p>
            <button
              type="button"
              onClick={() => void workspace.choose(slug)}
              className="mt-3 rounded-lg bg-clay px-3 py-1.5 text-sm text-clay-foreground transition-colors hover:opacity-90"
            >
              {t("workspace.chooseFolder")}
            </button>
          </div>
        )}
      </section>

      {/* Confiance */}
      <section className="rounded-xl border border-border p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-medium">
              <ShieldCheck className="size-4" /> {t("workspace.trustTitle")}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("workspace.trustHint")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={trusted}
            disabled={!root}
            onClick={() => void workspace.setTrusted(slug, !trusted)}
            className={cn(
              "relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-40",
              trusted ? "bg-clay" : "bg-muted",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 size-5 rounded-full bg-white transition-transform",
                trusted ? "translate-x-5" : "translate-x-0.5",
              )}
            />
          </button>
        </div>
      </section>

      {/* Denylist additionnelle */}
      <section className="rounded-xl border border-border p-4">
        <h3 className="text-sm font-medium">{t("workspace.denyTitle")}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("workspace.denyHint")}
        </p>
        <input
          type="text"
          value={denyInput}
          onChange={(e) => setDenyInput(e.target.value)}
          placeholder="secrets, *.pdf, tmp"
          className="mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-clay/40"
        />
        <button
          type="button"
          onClick={() => void saveDeny()}
          className="mt-2 rounded-lg border border-border px-3 py-1.5 text-sm transition-colors hover:bg-accent"
        >
          {savedDeny ? t("workspace.denySaved") : t("workspace.denySave")}
        </button>
      </section>

      {/* Journal d'activité */}
      <section className="rounded-xl border border-border p-4">
        <h3 className="flex items-center gap-2 text-sm font-medium">
          <History className="size-4" /> {t("workspace.activityTitle")}
        </h3>
        {activity.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t("workspace.activityEmpty")}
          </p>
        ) : (
          <ul className="mt-3 flex flex-col gap-1.5">
            {activity.map((a, i) => (
              <li
                key={`${a.at}-${i}`}
                className="flex items-center gap-2 text-xs"
                title={formatWhen(a.at, locale)}
              >
                <span
                  className={cn(
                    "inline-block size-1.5 shrink-0 rounded-full",
                    a.ok ? "bg-emerald-500" : "bg-destructive",
                  )}
                />
                <span className="w-20 shrink-0 text-muted-foreground">{opLabel(a.op)}</span>
                <span className="truncate font-mono text-foreground">{a.path}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
});
