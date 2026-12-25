import { readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";

import { electronApp, is, optimizer } from "@electron-toolkit/utils";
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from "electron";
import { autoUpdater } from "electron-updater";

import { AuthService, registerAuthIpc } from "./auth";
import { installAutoUpdate, type UpdaterLike } from "./desktop/autoupdate";
import { appendCrashLog, type CrashKind, formatCrashLine } from "./desktop/crashlog";
import {
  type DeepLinkAction,
  deepLinkFromArgv,
  parseDeepLink,
  PROTOCOL,
} from "./desktop/deeplink";
import { buildMenuTemplate } from "./desktop/menu";
import { registerWorkspaceIpc } from "./desktop/workspace";

import icon from "../../build/icon.png?asset";

// Fenêtre principale, référencée pour le focus (seconde instance, deep-link).
let mainWindow: BrowserWindow | null = null;

// Persistance durable des conversations : fichier JSON dans le dossier userData
// (pas de plafond ~5-10 Mo comme localStorage, survit au vidage du cache web).
function conversationsFile(): string {
  return join(app.getPath("userData"), "conversations.json");
}

async function readConversations(): Promise<unknown> {
  try {
    const data: unknown = JSON.parse(await readFile(conversationsFile(), "utf-8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return []; // fichier absent (1er lancement) ou illisible
  }
}

async function writeConversations(data: unknown): Promise<void> {
  // Écriture atomique : fichier temporaire puis rename, pour ne jamais laisser
  // un JSON tronqué en cas d'interruption.
  const file = conversationsFile();
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(data), "utf-8");
  await rename(tmp, file);
}

function registerStorageIpc(): void {
  ipcMain.handle("conversations:load", () => readConversations());
  ipcMain.handle("conversations:save", (_event, data: unknown) => writeConversations(data));
}

// Dernier dossier d'export choisi, pour rouvrir le dialogue au bon endroit (session courante).
let lastExportDir: string | null = null;
const MAX_EXPORT_BYTES = 5_000_000; // plafond ~5 Mo pour un export texte

/**
 * Export de fichier déclenché par le renderer : ouvre un dialogue natif
 * « Enregistrer sous… ». Le chemin provient UNIQUEMENT du dialogue (jamais du
 * contenu ni du backend) ; on ne garde que le nom de base de la suggestion.
 */
function registerFsIpc(): void {
  ipcMain.handle(
    "fs:saveFile",
    async (
      _event,
      opts: { suggestedName?: string; content?: string },
    ): Promise<{ saved: boolean; path?: string }> => {
      const name = basename(opts?.suggestedName?.trim() || "export.txt");
      const content = String(opts?.content ?? "");
      if (content.length > MAX_EXPORT_BYTES) return { saved: false };

      const ext = extname(name).replace(/^\./, "") || "txt";
      const defaultPath = lastExportDir ? join(lastExportDir, name) : name;
      const options = {
        defaultPath,
        filters: [
          { name: ext.toUpperCase(), extensions: [ext] },
          { name: "Tous les fichiers", extensions: ["*"] },
        ],
      };

      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { saved: false };

      await writeFile(result.filePath, content, "utf-8");
      lastExportDir = dirname(result.filePath);
      return { saved: true, path: result.filePath };
    },
  );
}

// Backend appelé par le renderer (client léger). Surchargeable via l'env.
const API_ORIGIN = process.env["ARCHITECTO_API_ORIGIN"] ?? "http://localhost:8000";

function applyProductionCSP(): void {
  // CSP stricte en prod seulement : en dev, le HMR de Vite a besoin d'inline scripts.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self' ${API_ORIGIN}`,
  ].join("; ");

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [csp],
      },
    });
  });
}

function createWindow(): void {
  const isMac = process.platform === "darwin";
  const window = new BrowserWindow({
    width: 1100,
    height: 750,
    show: false,
    autoHideMenuBar: true,
    icon,
    // Barre de titre intégrée : on masque le titre natif (« Architecto » en double
    // avec le wordmark) et on dessine notre propre en-tête draggable côté renderer.
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    ...(isMac
      ? {}
      : {
          // Boutons système (réduire/agrandir/fermer) superposés à droite, fond
          // transparent pour laisser transparaître l'en-tête ; symbole neutre.
          titleBarOverlay: { color: "#00000000", symbolColor: "#8a8a8a", height: 44 },
        }),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow = window;
  window.on("ready-to-show", () => window.show());
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  // Les liens externes s'ouvrent dans le navigateur, pas dans l'app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });

  // Dev : serveur Vite (HMR). Prod : fichier buildé.
  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    void window.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

/** Ramène la fenêtre au premier plan (seconde instance, deep-link), ou la recrée. */
function focusMainWindow(): void {
  if (!mainWindow) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** Applique une action deep-link : focus, puis éventuelle action côté renderer. */
function dispatchDeepLink(action: DeepLinkAction): void {
  focusMainWindow();
  if (action.type === "new-conversation") {
    mainWindow?.webContents.send("app:action", { type: "new-conversation" });
  }
}

/** Vérification manuelle des mises à jour (no-op en dev : app non packagée). */
function checkForUpdates(): void {
  if (is.dev) return;
  void autoUpdater.checkForUpdates().catch(() => {
    /* réseau indisponible / pas de release : silencieux (déjà journalisé) */
  });
}

/** Menu natif localisé : « Nouvelle conversation » relayée au renderer, À propos. */
function installMenu(): void {
  const template = buildMenuTemplate({
    isMac: process.platform === "darwin",
    isDev: is.dev,
    appName: "Architecto",
    onNewConversation: () =>
      mainWindow?.webContents.send("app:action", { type: "new-conversation" }),
    onAbout: () => {
      void dialog.showMessageBox({
        type: "info",
        title: "À propos d'Architecto",
        message: "Architecto",
        detail: `Copilote d'architecture logicielle.\nVersion ${app.getVersion()}`,
        buttons: ["OK"],
      });
    },
    onCheckUpdates: is.dev ? undefined : checkForUpdates,
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Mise à jour auto (GitHub Releases, non signée) : vérifie au démarrage en prod. */
function setupAutoUpdate(): void {
  const logDir = join(app.getPath("userData"), "logs");
  installAutoUpdate({
    updater: autoUpdater as unknown as UpdaterLike,
    platform: process.platform,
    isDev: is.dev,
    showRestartPrompt: async (version) => {
      const { response } = await dialog.showMessageBox({
        type: "info",
        title: "Mise à jour prête",
        message: version
          ? `La version ${version} a été téléchargée.`
          : "Une mise à jour a été téléchargée.",
        detail: "Redémarrer maintenant pour l'installer ?",
        buttons: ["Redémarrer", "Plus tard"],
        defaultId: 0,
        cancelId: 1,
      });
      return response === 0;
    },
    openReleases: () =>
      void shell.openExternal(
        "https://github.com/horacioskrp/architecto/releases/latest",
      ),
    log: (line) =>
      void appendCrashLog(logDir, `${new Date().toISOString()} [update] ${line}\n`),
  });
}

/** Enregistre la journalisation locale des incidents (aucun envoi externe). */
function installCrashLogging(): void {
  const logDir = join(app.getPath("userData"), "logs");
  const log = (kind: CrashKind, detail: string): void => {
    void appendCrashLog(logDir, formatCrashLine(kind, detail));
  };

  process.on("uncaughtException", (err) => log("uncaughtException", String(err?.stack ?? err)));
  process.on("unhandledRejection", (reason) =>
    log("unhandledRejection", String(reason)),
  );
  app.on("render-process-gone", (_e, _wc, details) => {
    log("render-process-gone", `reason=${details.reason} exitCode=${details.exitCode}`);
  });
  app.on("child-process-gone", (_e, details) => {
    log("child-process-gone", `type=${details.type} reason=${details.reason}`);
  });
}

// Verrou d'instance unique : une seconde exécution ne crée pas de fenêtre, elle
// ramène l'existante (et applique un éventuel deep-link passé en argv).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    const action = deepLinkFromArgv(argv);
    if (action) dispatchDeepLink(action);
    else focusMainWindow();
  });

  // macOS : le lien arrive via l'évènement open-url.
  app.on("open-url", (event, url) => {
    event.preventDefault();
    const action = parseDeepLink(url);
    if (action) dispatchDeepLink(action);
  });

  void app.whenReady().then(() => {
    electronApp.setAppUserModelId("com.architecto.app");

    // Enregistre le schéma `architecto://` (en dev, pointe sur l'exécutable +
    // le script courant pour que le relancement fonctionne).
    if (is.dev && process.platform === "win32") {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
        resolve(process.argv[1] ?? ""),
      ]);
    } else {
      app.setAsDefaultProtocolClient(PROTOCOL);
    }

    if (!is.dev) {
      applyProductionCSP();
    }

    installCrashLogging();
    installMenu();
    registerStorageIpc();
    registerWorkspaceIpc(() => mainWindow);
    registerFsIpc();
    // La session persistée est restaurée en tâche de fond ; `status`/`getToken`
    // attendent cette promesse pour refléter une éventuelle reconnexion silencieuse.
    const authService = new AuthService();
    registerAuthIpc(ipcMain, authService, authService.restore());

    app.on("browser-window-created", (_event, window) => {
      optimizer.watchWindowShortcuts(window);
    });

    createWindow();
    setupAutoUpdate();

    // Lien deep au tout premier lancement (Windows/Linux : présent dans argv).
    const initial = deepLinkFromArgv(process.argv);
    if (initial && initial.type !== "focus") dispatchDeepLink(initial);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
