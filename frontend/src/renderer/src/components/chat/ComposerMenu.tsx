import { type FormEvent, useEffect, useRef, useState } from "react";
import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  FolderPlus,
  ImagePlus,
  Plus,
  ShieldCheck,
} from "lucide-react";

import { useStores } from "@/stores/context";

/** Raccourci d'ajout de pièce jointe, selon la plateforme. */
const ATTACH_SHORTCUT =
  typeof navigator !== "undefined" && /mac/i.test(navigator.platform) ? "⌘U" : "Ctrl+U";

type View = "root" | "auth" | "create";

/**
 * Menu du bouton `+` du composer. Regroupe les actions de contexte : joindre un
 * fichier/une image, associer un dossier au projet, choisir le mode d'autorisation
 * des écritures, et créer un projet (nom + dossier). Popover fait main (même patron
 * que ProjectPicker/ModelPicker : ouverture vers le haut, fermeture au clic extérieur).
 */
export const ComposerMenu = observer(function ComposerMenu({
  onAttach,
}: {
  onAttach: () => void;
}) {
  const { t } = useTranslation("chat");
  const { chat, workspace } = useStores();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("root");
  const [newProject, setNewProject] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const slug = chat.project.trim();
  const hasProject = slug !== "";
  const root = hasProject ? workspace.rootFor(slug) : undefined;
  const trusted = hasProject && workspace.isTrusted(slug);

  // Fermeture au clic extérieur + retour à la vue racine.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function close(): void {
    setOpen(false);
    setView("root");
    setNewProject("");
  }

  function toggle(): void {
    if (open) {
      close();
      return;
    }
    // Recharge l'état du dossier/confiance du projet courant à l'ouverture.
    if (hasProject) void workspace.refresh(slug);
    setOpen(true);
  }

  function pickAttachment(): void {
    onAttach();
    close();
  }

  function chooseFolder(): void {
    if (!hasProject) {
      setView("create");
      return;
    }
    void workspace.choose(slug);
    close();
  }

  function setMode(auto: boolean): void {
    if (hasProject) void workspace.setTrusted(slug, auto);
  }

  async function submitProject(e: FormEvent): Promise<void> {
    e.preventDefault();
    const name = newProject.trim();
    if (!name) return;
    chat.setProject(name);
    close();
    // Enchaîne sur l'association d'un dossier (le « ++ ») si disponible.
    if (workspace.available) await workspace.choose(name);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={t("menu.aria")}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border text-foreground transition-colors hover:bg-accent"
      >
        <Plus className="size-4" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-10 mb-1 w-64 rounded-xl border border-border bg-card p-1 shadow-lg"
        >
          {view === "root" && (
            <>
              <MenuItem icon={ImagePlus} label={t("menu.attach")} onClick={pickAttachment}>
                <kbd className="ml-auto rounded border border-border bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                  {ATTACH_SHORTCUT}
                </kbd>
              </MenuItem>

              <MenuItem
                icon={FolderPlus}
                label={t("menu.folder")}
                hint={root ? folderName(root) : undefined}
                onClick={chooseFolder}
                disabled={!workspace.available}
              />

              <MenuItem
                icon={ShieldCheck}
                label={t("menu.auth")}
                hint={hasProject && root ? t(trusted ? "menu.modeAuto" : "menu.modeAsk") : undefined}
                onClick={() => setView("auth")}
                disabled={!hasProject || !root}
                chevron
              />

              <div className="my-1 h-px bg-border" />

              <MenuItem icon={FolderGit2} label={t("menu.createProject")} onClick={() => setView("create")} chevron />
            </>
          )}

          {view === "auth" && (
            <>
              <SubHeader label={t("menu.auth")} onBack={() => setView("root")} />
              <ModeRow
                label={t("menu.modeAsk")}
                desc={t("menu.modeAskHint")}
                selected={!trusted}
                onClick={() => setMode(false)}
              />
              <ModeRow
                label={t("menu.modeAuto")}
                desc={t("menu.modeAutoHint")}
                selected={trusted}
                onClick={() => setMode(true)}
              />
            </>
          )}

          {view === "create" && (
            <>
              <SubHeader label={t("menu.createProject")} onBack={() => setView("root")} />
              <form onSubmit={submitProject} className="p-1.5">
                <input
                  autoFocus
                  value={newProject}
                  onChange={(e) => setNewProject(e.target.value)}
                  placeholder={t("menu.projectName")}
                  aria-label={t("menu.projectName")}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm focus:border-clay/50 focus:outline-none"
                />
                <p className="mt-1.5 px-0.5 text-[11px] text-muted-foreground">
                  {workspace.available ? t("menu.createHint") : t("menu.createHintNoFolder")}
                </p>
                <button
                  type="submit"
                  disabled={!newProject.trim()}
                  className="mt-2 w-full rounded-lg bg-clay px-3 py-1.5 text-sm text-clay-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {t("menu.createConfirm")}
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
});

/** Dernier segment d'un chemin de dossier (affichage compact). */
function folderName(root: string): string {
  return root.split(/[\\/]/).filter(Boolean).pop() ?? root;
}

function MenuItem({
  icon: Icon,
  label,
  hint,
  onClick,
  disabled,
  chevron,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  chevron?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="max-w-[7rem] shrink-0 truncate text-[11px] text-muted-foreground">{hint}</span>}
      {children}
      {chevron && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />}
    </button>
  );
}

function SubHeader({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mb-0.5 flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-accent"
    >
      <ChevronLeft className="size-3.5" />
      {label}
    </button>
  );
}

function ModeRow({
  label,
  desc,
  selected,
  onClick,
}: {
  label: string;
  desc: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onClick}
      className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-foreground">{label}</span>
        <span className="block text-[11px] text-muted-foreground">{desc}</span>
      </span>
      {selected && <Check className="mt-0.5 size-4 shrink-0 text-clay" />}
    </button>
  );
}
