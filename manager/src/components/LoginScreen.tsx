import { LogIn } from "lucide-react";

import { useAuth } from "@/auth/useAuth";
import { Button, ErrorText } from "@/components/ui";

export function LoginScreen() {
  const { login, error } = useAuth();
  return (
    <div className="flex h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">Console Manager</h1>
        <p className="mt-2 text-sm text-slate-500">
          Connectez-vous avec votre compte administrateur plateforme.
        </p>
        <Button className="mt-6 w-full" onClick={() => void login()}>
          <LogIn className="size-4" />
          Se connecter
        </Button>
        <ErrorText message={error} />
      </div>
    </div>
  );
}
