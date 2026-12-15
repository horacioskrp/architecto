import { observer } from "mobx-react-lite";
import { useEffect, type ReactNode } from "react";

import { LoginScreen } from "@/components/auth/LoginScreen";
import { useStores } from "@/stores/context";

/**
 * Porte d'authentification : charge le statut au montage, puis affiche l'écran
 * de connexion si l'auth est active et l'utilisateur non connecté. Sinon (auth
 * désactivée, hors Electron, ou déjà connecté), laisse passer l'application.
 */
export const AuthGate = observer(function AuthGate({ children }: { children: ReactNode }) {
  const { auth } = useStores();

  useEffect(() => {
    void auth.init();
  }, [auth]);

  if (!auth.ready) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <p className="text-sm text-muted-foreground">Chargement…</p>
      </div>
    );
  }

  if (auth.blocked) return <LoginScreen />;

  return <>{children}</>;
});
