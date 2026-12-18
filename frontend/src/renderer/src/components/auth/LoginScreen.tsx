import { observer } from "mobx-react-lite";
import { LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useStores } from "@/stores/context";

/** Écran plein affiché quand l'auth est active et l'utilisateur non connecté. */
export const LoginScreen = observer(function LoginScreen() {
  const { auth } = useStores();

  return (
    <div className="flex h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-foreground">Architecto</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Connectez-vous pour accéder à votre copilote d&apos;architecture.
        </p>

        <Button
          type="button"
          className="mt-6 w-full"
          disabled={auth.busy}
          onClick={() => void auth.login()}
        >
          <LogIn className="size-4" />
          {auth.busy ? "Connexion en cours…" : "Se connecter"}
        </Button>

        {auth.busy && (
          <p className="mt-3 text-xs text-muted-foreground">
            Terminez la connexion dans votre navigateur, puis revenez ici.
          </p>
        )}
        {auth.error && <p className="mt-3 text-xs text-destructive">{auth.error}</p>}
      </div>
    </div>
  );
});
