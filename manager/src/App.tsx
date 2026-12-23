import { Navigate, Route, Routes } from "react-router-dom";

import { PermissionsProvider } from "@/auth/permissions";
import { useAuth } from "@/auth/useAuth";
import { Layout } from "@/components/Layout";
import { LoginScreen } from "@/components/LoginScreen";
import { AuditPage } from "@/pages/AuditPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { KnowledgePage } from "@/pages/KnowledgePage";
import { MemoryPage } from "@/pages/MemoryPage";
import { OrgsPage } from "@/pages/OrgsPage";
import { PermissionsPage } from "@/pages/PermissionsPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { RolesPage } from "@/pages/RolesPage";
import { UsersPage } from "@/pages/UsersPage";

export function App() {
  const { booting, enabled, authenticated } = useAuth();

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Chargement…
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
          <Route path="orgs" element={<OrgsPage />} />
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
