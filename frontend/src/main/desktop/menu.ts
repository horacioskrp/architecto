import type { MenuItemConstructorOptions } from "electron";

// Construction du menu natif localisé (FR). Fonction pure (import de type
// seulement) pour rester testable sans runtime Electron ; l'assemblage effectif
// (`Menu.buildFromTemplate` / `setApplicationMenu`) vit dans `main/index.ts`.

export interface MenuActions {
  isMac: boolean;
  isDev: boolean;
  appName: string;
  onNewConversation: () => void;
  onAbout: () => void;
  /** Vérification manuelle des mises à jour (absente si l'updater n'est pas actif). */
  onCheckUpdates?: () => void;
}

type Item = MenuItemConstructorOptions;

export function buildMenuTemplate(a: MenuActions): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [];

  const updateItem: Item[] = a.onCheckUpdates
    ? [{ label: "Rechercher les mises à jour…", click: a.onCheckUpdates }]
    : [];

  if (a.isMac) {
    template.push({
      label: a.appName,
      submenu: [
        { label: `À propos de ${a.appName}`, click: a.onAbout },
        ...updateItem,
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide", label: `Masquer ${a.appName}` },
        { role: "hideOthers", label: "Masquer les autres" },
        { role: "unhide", label: "Tout afficher" },
        { type: "separator" },
        { role: "quit", label: `Quitter ${a.appName}` },
      ],
    });
  }

  template.push({
    label: "Fichier",
    submenu: [
      {
        label: "Nouvelle conversation",
        accelerator: "CmdOrCtrl+N",
        click: a.onNewConversation,
      },
      { type: "separator" },
      a.isMac
        ? { role: "close", label: "Fermer" }
        : { role: "quit", label: "Quitter" },
    ],
  });

  template.push({
    label: "Édition",
    submenu: [
      { role: "undo", label: "Annuler" },
      { role: "redo", label: "Rétablir" },
      { type: "separator" },
      { role: "cut", label: "Couper" },
      { role: "copy", label: "Copier" },
      { role: "paste", label: "Coller" },
      { role: "selectAll", label: "Tout sélectionner" },
    ],
  });

  const viewItems: Item[] = [{ role: "reload", label: "Recharger" }];
  if (a.isDev) {
    viewItems.push({ role: "toggleDevTools", label: "Outils de développement" });
  }
  viewItems.push(
    { type: "separator" },
    { role: "resetZoom", label: "Zoom par défaut" },
    { role: "zoomIn", label: "Agrandir" },
    { role: "zoomOut", label: "Réduire" },
    { type: "separator" },
    { role: "togglefullscreen", label: "Plein écran" },
  );
  template.push({ label: "Affichage", submenu: viewItems });

  const windowItems: Item[] = [{ role: "minimize", label: "Réduire" }];
  if (a.isMac) {
    windowItems.push(
      { role: "zoom", label: "Zoom" },
      { type: "separator" },
      { role: "front", label: "Tout ramener au premier plan" },
    );
  } else {
    windowItems.push({ role: "close", label: "Fermer" });
  }
  template.push({ label: "Fenêtre", submenu: windowItems });

  if (!a.isMac) {
    template.push({
      label: "Aide",
      submenu: [...updateItem, { label: `À propos de ${a.appName}`, click: a.onAbout }],
    });
  }

  return template;
}
