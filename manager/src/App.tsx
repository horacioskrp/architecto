import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes } from "react-router-dom";

import { PermissionsProvider } from "@/auth/permissions";
import { takeActionStatus } from "@/auth/service";
import { useAuth } from "@/auth/useAuth";
import { useToast } from "@/components/radix/Toast";
import { Layout } from "@/components/Layout";
import { LoginScreen } from "@/components/LoginScreen";
import { AuditPage } from "@/pages/AuditPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { KnowledgePage } from "@/pages/KnowledgePage";
import { MemoryPage } from "@/pages/MemoryPage";
import { ModelsPage } from "@/pages/ModelsPage";
import { OrgsPage } from "@/pages/OrgsPage";
import { PermissionsPage } from "@/pages/PermissionsPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { RolesPage } from "@/pages/RolesPage";
import { UsagePage } from "@/pages/UsagePage";
import { UsersPage } from "@/pages/UsersPage";

export function App() {
  const { t } = useTranslation("common");
  const { booting, enabled, authenticated } = useAuth();
  const { notify } = useToast();

  // Retour d'une Application Initiated Action Keycloak : Keycloak renvoie sur la
  // racine, donc le toast est géré ici (au niveau app) pour s'afficher quelle que
  // soit la page d'atterrissage.
  useEffect(() => {
    if (booting) return;
    const result = takeActionStatus();
    if (!result) return;
    const label =
      result.action === "UPDATE_PASSWORD"
        ? t("accountAction.password")
        : result.action === "CONFIGURE_TOTP"
          ? t("accountAction.totp")
          : t("accountAction.generic");
    if (result.status === "success") notify(t("accountAction.updated", { label }), "success");
    else if (result.status === "cancelled") notify(t("accountAction.cancelled", { label }), "error");
    else notify(t("accountAction.failed", { label }), "error");
  }, [booting, notify, t]);

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        {t("actions.loading")}
      </div>
    );
  }

  if (enabled && !authenticated) return <LoginScreen />;

  return (
    <PermissionsProvider>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="usage" element={<UsagePage />} />
          <Route path="orgs" element={<OrgsPage />} />
          <Route path="models" element={<ModelsPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="roles" element={<RolesPage />} />
          <Route path="permissions" element={<PermissionsPage />} />
          <Route path="knowledge" element={<KnowledgePage />} />
          <Route path="memory" element={<MemoryPage />} />
          <Route path="audit" element={<AuditPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </PermissionsProvider>
  );
}
