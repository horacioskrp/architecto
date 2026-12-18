import { Navigate, Route, Routes } from "react-router-dom";

import { useAuth } from "@/auth/useAuth";
import { Layout } from "@/components/Layout";
import { LoginScreen } from "@/components/LoginScreen";
import { AuditPage } from "@/pages/AuditPage";
import { GrantsPage } from "@/pages/GrantsPage";
import { KnowledgePage } from "@/pages/KnowledgePage";
import { OrgsPage } from "@/pages/OrgsPage";
import { UsersPage } from "@/pages/UsersPage";

export function App() {
  const { booting, enabled, authenticated } = useAuth();

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-slate-400">
        Chargement…
      </div>
    );
  }

  if (enabled && !authenticated) return <LoginScreen />;

  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Navigate to="/orgs" replace />} />
        <Route path="orgs" element={<OrgsPage />} />
        <Route path="grants" element={<GrantsPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="knowledge" element={<KnowledgePage />} />
        <Route path="audit" element={<AuditPage />} />
        <Route path="*" element={<Navigate to="/orgs" replace />} />
      </Route>
    </Routes>
  );
}
