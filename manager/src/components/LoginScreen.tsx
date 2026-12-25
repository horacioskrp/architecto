import { useTranslation } from "react-i18next";
import { MdLogin } from "react-icons/md";

import { useAuth } from "@/auth/useAuth";
import { Button, ErrorText } from "@/components/ui";

export function LoginScreen() {
  const { t } = useTranslation("login");
  const { login, error } = useAuth();
  return (
    <div className="flex h-screen flex-col bg-background">
      <div className="flex h-14 items-center border-b pl-5">
        <span className="text-sm font-bold tracking-[0.18em] text-foreground">ARCHITECTO</span>
      </div>
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm rounded-lg border bg-card p-8 text-center text-card-foreground shadow-sm">
          <h1 className="text-lg font-semibold text-foreground">{t("title")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t("subtitle")}</p>
          <Button className="mt-6 w-full" onClick={() => void login()}>
            <MdLogin className="size-4" />
            {t("signIn")}
          </Button>
          <ErrorText message={error} />
        </div>
      </div>
    </div>
  );
}
