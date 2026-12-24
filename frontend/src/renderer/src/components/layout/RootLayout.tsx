import { observer } from "mobx-react-lite";
import { Outlet } from "react-router-dom";

import { AppHeader } from "@/components/layout/AppHeader";
import { ConversationSidebar } from "@/components/layout/ConversationSidebar";
import { SettingsModal } from "@/components/settings/SettingsModal";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useStores } from "@/stores/context";

export const RootLayout = observer(function RootLayout() {
  const { ui } = useStores();
  useKeyboardShortcuts();

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background">
      <AppHeader />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {ui.sidebarOpen && <ConversationSidebar />}
        <main className="relative flex min-w-0 flex-1 flex-col">
          <Outlet />
        </main>
      </div>
      <SettingsModal />
    </div>
  );
});
