import { observer } from "mobx-react-lite";
import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { LoginScreen } from "@/components/auth/LoginScreen";
import { useStores } from "@/stores/context";

/**
 * Porte d'authentification : charge le statut au montage, puis affiche l'écran
 * de connexion si l'auth est active et l'utilisateur non connecté. Sinon (auth
 * désactivée, hors Electron, ou déjà connecté), laisse passer l'application.
 */
export const AuthGate = observer(function AuthGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation("common");
  const { auth, permissions, models } = useStores();

  useEffect(() => {
    void auth.init();
  }, [auth]);

  // Une fois l'auth résolue et l'app accessible (connecté ou auth désactivée),
  // on charge les permissions effectives qui pilotent le masquage des features,
  // ainsi que les modèles activés (sélecteur du composer).
  useEffect(() => {
    if (auth.ready && !auth.blocked) {
      void permissions.load();
      void models.load();
    }
  }, [auth.ready, auth.blocked, permissions, models]);

  if (!auth.ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <p className="text-sm text-muted-foreground">{t("actions.loading")}</p>
      </div>
    );
  }

  if (auth.blocked) return <LoginScreen />;

  return <>{children}</>;
});
