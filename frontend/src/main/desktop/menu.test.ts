// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { buildMenuTemplate, type MenuActions } from "./menu";

const base: MenuActions = {
  isMac: false,
  isDev: false,
  appName: "Architecto",
  onNewConversation: vi.fn(),
  onAbout: vi.fn(),
};

const labels = (template: ReturnType<typeof buildMenuTemplate>): string[] =>
  template.map((m) => String(m.label));

describe("buildMenuTemplate", () => {
  it("Windows/Linux : pas de menu applicatif, menus Fichier→Aide", () => {
    expect(labels(buildMenuTemplate(base))).toEqual([
      "Fichier",
      "Édition",
      "Affichage",
      "Fenêtre",
      "Aide",
    ]);
  });

  it("mac : premier menu = nom de l'app, pas de menu Aide dédié", () => {
    const l = labels(buildMenuTemplate({ ...base, isMac: true }));
    expect(l[0]).toBe("Architecto");
    expect(l).not.toContain("Aide");
  });

  it("« Nouvelle conversation » porte l'accélérateur et le callback", () => {
    const onNewConversation = vi.fn();
    const t = buildMenuTemplate({ ...base, onNewConversation });
    const fichier = t.find((m) => m.label === "Fichier")!;
    const sub = fichier.submenu as { label?: string; accelerator?: string; click?: () => void }[];
    const item = sub.find((i) => i.label === "Nouvelle conversation")!;
    expect(item.accelerator).toBe("CmdOrCtrl+N");
    item.click?.();
    expect(onNewConversation).toHaveBeenCalledOnce();
  });

  it("les outils de développement n'apparaissent qu'en dev", () => {
    const prod = buildMenuTemplate(base).find((m) => m.label === "Affichage")!;
    const dev = buildMenuTemplate({ ...base, isDev: true }).find(
      (m) => m.label === "Affichage",
    )!;
    const roles = (menu: typeof prod): string[] =>
      (menu.submenu as { role?: string }[]).map((i) => i.role ?? "");
    expect(roles(prod)).not.toContain("toggleDevTools");
    expect(roles(dev)).toContain("toggleDevTools");
  });

  it("À propos déclenche le callback (Aide sur Windows/Linux)", () => {
    const onAbout = vi.fn();
    const aide = buildMenuTemplate({ ...base, onAbout }).find((m) => m.label === "Aide")!;
    const sub = aide.submenu as { label?: string; click?: () => void }[];
    const about = sub.find((i) => i.label === "À propos de Architecto")!;
    about.click?.();
    expect(onAbout).toHaveBeenCalledOnce();
  });

  it("« Rechercher les mises à jour » présent seulement si onCheckUpdates fourni", () => {
    const sansMaj = buildMenuTemplate(base).find((m) => m.label === "Aide")!;
    const labelsSans = (sansMaj.submenu as { label?: string }[]).map((i) => i.label);
    expect(labelsSans).not.toContain("Rechercher les mises à jour…");

    const onCheckUpdates = vi.fn();
    const avecMaj = buildMenuTemplate({ ...base, onCheckUpdates }).find(
      (m) => m.label === "Aide",
    )!;
    const sub = avecMaj.submenu as { label?: string; click?: () => void }[];
    const item = sub.find((i) => i.label === "Rechercher les mises à jour…")!;
    expect(item).toBeDefined();
    item.click?.();
    expect(onCheckUpdates).toHaveBeenCalledOnce();
  });
});
