// Mise à jour automatique via electron-updater + GitHub Releases (non signé
// pour l'instant). Le cœur est une fonction injectable (updater/dialog/shell
// fournis par l'appelant) pour rester testable sans Electron ni réseau.

/** Sous-ensemble d'`electron-updater.autoUpdater` dont on dépend. */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
}

/** On ne vérifie qu'en production (en dev l'app n'est pas packagée). */
export function shouldCheckForUpdates(isDev: boolean): boolean {
  return !isDev;
}

/**
 * L'auto-installation n'est possible que là où une mise à jour non signée passe :
 * Windows (NSIS) et Linux (AppImage). Sur macOS, Squirrel exige une signature →
 * on se contente de vérifier et de renvoyer vers la page de releases.
 */
export function canSelfInstall(platform: NodeJS.Platform): boolean {
  return platform === "win32" || platform === "linux";
}

export interface AutoUpdateDeps {
  updater: UpdaterLike;
  platform: NodeJS.Platform;
  isDev: boolean;
  /** Demande à l'utilisateur de redémarrer ; résout `true` pour installer tout de suite. */
  showRestartPrompt: (version: string) => Promise<boolean>;
  /** Ouvre la page des releases (cas non auto-installable, ex. macOS non signé). */
  openReleases: () => void;
  log: (line: string) => void;
}

/** Branche electron-updater : vérification au démarrage + gestion des évènements. */
export function installAutoUpdate(d: AutoUpdateDeps): void {
  if (!shouldCheckForUpdates(d.isDev)) return;

  const selfInstall = canSelfInstall(d.platform);
  d.updater.autoDownload = selfInstall;
  d.updater.autoInstallOnAppQuit = selfInstall;

  d.updater.on("update-available", (info) => {
    const version = (info as { version?: string } | undefined)?.version ?? "?";
    d.log(`update-available ${version}`);
    // Pas d'auto-install (macOS non signé) : on dirige vers la release.
    if (!selfInstall) d.openReleases();
  });

  d.updater.on("update-downloaded", (info) => {
    const version = (info as { version?: string } | undefined)?.version ?? "";
    d.log(`update-downloaded ${version}`);
    void d.showRestartPrompt(version).then((now) => {
      if (now) d.updater.quitAndInstall();
    });
  });

  d.updater.on("error", (err) => d.log(`update-error ${String(err)}`));

  void Promise.resolve(d.updater.checkForUpdates()).catch((err) =>
    d.log(`update-check-failed ${String(err)}`),
  );
}
