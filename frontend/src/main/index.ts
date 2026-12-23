import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { electronApp, is, optimizer } from "@electron-toolkit/utils";
import { app, BrowserWindow, ipcMain, session, shell } from "electron";

import { AuthService, registerAuthIpc } from "./auth";

import icon from "../../build/icon.png?asset";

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
  const window = new BrowserWindow({
    width: 1100,
    height: 750,
    show: false,
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.on("ready-to-show", () => window.show());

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

void app.whenReady().then(() => {
  electronApp.setAppUserModelId("com.architecto.app");

  if (!is.dev) {
    applyProductionCSP();
  }

  registerStorageIpc();
  // La session persistée est restaurée en tâche de fond ; `status`/`getToken`
  // attendent cette promesse pour refléter une éventuelle reconnexion silencieuse.
  const authService = new AuthService();
  registerAuthIpc(ipcMain, authService, authService.restore());

  app.on("browser-window-created", (_event, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
