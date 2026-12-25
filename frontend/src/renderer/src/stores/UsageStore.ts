import { makeAutoObservable, runInAction } from "mobx";

import i18n from "@/i18n";
import { type UserUsage, fetchMyUsage } from "@/api/client";

/**
 * Consommation de tokens de l'utilisateur courant (self-service), servie par
 * `GET /api/v1/me/usage`. Chargée à l'ouverture du tiroir « Ma consommation ».
 */
export class UsageStore {
  summary: UserUsage | null = null;
  loading = false;
  error: string | null = null;

  constructor() {
    makeAutoObservable(this);
  }

  async load(): Promise<void> {
    if (this.loading) return;
    runInAction(() => {
      this.loading = true;
      this.error = null;
    });
    try {
      const summary = await fetchMyUsage();
      runInAction(() => {
        this.summary = summary;
      });
    } catch {
      runInAction(() => {
        this.error = i18n.t("settings:usage.loadError");
      });
    } finally {
      runInAction(() => {
        this.loading = false;
      });
    }
  }
}
