// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  type AutoUpdateDeps,
  canSelfInstall,
  installAutoUpdate,
  shouldCheckForUpdates,
  type UpdaterLike,
} from "./autoupdate";

// Faux updater : enregistre les listeners et permet de les déclencher.
function fakeUpdater(): UpdaterLike & {
  emit: (event: string, arg?: unknown) => void;
  checkCalls: number;
  quitCalls: number;
} {
  const listeners: Record<string, (arg?: unknown) => void> = {};
  let checkCalls = 0;
  let quitCalls = 0;
  return {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    on(event, listener) {
      listeners[event] = listener as (arg?: unknown) => void;
      return this;
    },
    checkForUpdates() {
      checkCalls += 1;
      return Promise.resolve(null);
    },
    quitAndInstall() {
      quitCalls += 1;
    },
    emit(event, arg) {
      listeners[event]?.(arg);
    },
    get checkCalls() {
      return checkCalls;
    },
    get quitCalls() {
      return quitCalls;
    },
  };
}

const deps = (updater: UpdaterLike, over: Partial<AutoUpdateDeps> = {}): AutoUpdateDeps => ({
  updater,
  platform: "win32",
  isDev: false,
  showRestartPrompt: vi.fn().mockResolvedValue(false),
  openReleases: vi.fn(),
  log: vi.fn(),
  ...over,
});

describe("shouldCheckForUpdates / canSelfInstall", () => {
  it("ne vérifie pas en dev", () => {
    expect(shouldCheckForUpdates(true)).toBe(false);
    expect(shouldCheckForUpdates(false)).toBe(true);
  });

  it("auto-install seulement sur win/linux", () => {
    expect(canSelfInstall("win32")).toBe(true);
    expect(canSelfInstall("linux")).toBe(true);
    expect(canSelfInstall("darwin")).toBe(false);
  });
});

describe("installAutoUpdate", () => {
  it("dev : no-op (pas de vérification)", () => {
    const u = fakeUpdater();
    installAutoUpdate(deps(u, { isDev: true }));
    expect(u.checkCalls).toBe(0);
  });

  it("win : active l'auto-download et vérifie au démarrage", () => {
    const u = fakeUpdater();
    installAutoUpdate(deps(u));
    expect(u.autoDownload).toBe(true);
    expect(u.autoInstallOnAppQuit).toBe(true);
    expect(u.checkCalls).toBe(1);
  });

  it("mac : pas d'auto-download ; update-available ouvre les releases", () => {
    const u = fakeUpdater();
    const openReleases = vi.fn();
    installAutoUpdate(deps(u, { platform: "darwin", openReleases }));
    expect(u.autoDownload).toBe(false);
    u.emit("update-available", { version: "1.2.3" });
    expect(openReleases).toHaveBeenCalledOnce();
  });

  it("win : update-available ne force pas l'ouverture des releases", () => {
    const u = fakeUpdater();
    const openReleases = vi.fn();
    installAutoUpdate(deps(u, { openReleases }));
    u.emit("update-available", { version: "1.2.3" });
    expect(openReleases).not.toHaveBeenCalled();
  });

  it("update-downloaded + accord utilisateur → quitAndInstall", async () => {
    const u = fakeUpdater();
    const showRestartPrompt = vi.fn().mockResolvedValue(true);
    installAutoUpdate(deps(u, { showRestartPrompt }));
    u.emit("update-downloaded", { version: "2.0.0" });
    await Promise.resolve(); // laisse la promesse du prompt se résoudre
    await Promise.resolve();
    expect(showRestartPrompt).toHaveBeenCalledWith("2.0.0");
    expect(u.quitCalls).toBe(1);
  });

  it("journalise les erreurs d'update sans lever", () => {
    const u = fakeUpdater();
    const log = vi.fn();
    installAutoUpdate(deps(u, { log }));
    u.emit("error", new Error("boom"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("update-error"));
  });
});
