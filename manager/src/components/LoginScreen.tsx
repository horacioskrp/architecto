import { MdLogin } from "react-icons/md";

import { useAuth } from "@/auth/useAuth";
import { Button, ErrorText } from "@/components/ui";

export function LoginScreen() {
  const { login, error } = useAuth();
  return (
    <div className="flex h-screen flex-col bg-page">
      <div className="flex h-14 items-center gap-2.5 bg-topbar pl-5 text-white">
        <span className="grid size-7 place-items-center rounded bg-accent text-sm font-black text-white">A</span>
        <span className="text-sm font-bold tracking-[0.18em]">ARCHITECTO</span>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm rounded border border-line bg-card p-8 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-ink">Console Manager</h1>
          <p className="mt-2 text-sm text-muted">
            Connectez-vous avec votre compte administrateur plateforme.
          </p>
          <Button className="mt-6 w-full" onClick={() => void login()}>
            <MdLogin className="size-4" />
            Se connecter
          </Button>
          <ErrorText message={error} />
        </div>
      </div>
    </div>
  );
}
