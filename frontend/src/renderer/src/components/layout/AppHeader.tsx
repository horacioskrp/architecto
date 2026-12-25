import { observer } from "mobx-react-lite";
import { useTranslation } from "react-i18next";
import { PanelLeft } from "lucide-react";

import { Wordmark } from "@/components/layout/Brand";
import { useStores } from "@/stores/context";

// Sur macOS, les « feux tricolores » occupent le coin haut-gauche : on décale le contenu.
const isMac = typeof navigator !== "undefined" && navigator.userAgent.includes("Macintosh");

/**
 * Barre de titre applicative (remplace le titre natif de la fenêtre).
 * Zone draggable `-webkit-app-region: drag` ; les contrôles repassent en `no-drag`.
 * La droite est laissée libre pour les boutons système (Window Controls Overlay).
 */
export const AppHeader = observer(function AppHeader() {
  const { t } = useTranslation("layout");
  const { ui } = useStores();

  return (
    <header
      className={`flex h-11 shrink-0 items-center gap-2 border-b border-border/60 bg-sidebar px-3 [-webkit-app-region:drag] ${
        isMac ? "pl-[76px]" : ""
      }`}
    >
      <button
        type="button"
        onClick={() => ui.toggleSidebar()}
        className="rounded-md p-1.5 text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-accent hover:text-foreground"
        title={ui.sidebarOpen ? t("sidebar.hide") : t("sidebar.show")}
        aria-label={t("sidebar.toggle")}
      >
        <PanelLeft className="size-4" />
      </button>
      <Wordmark />
      <div className="flex-1" />
    </header>
  );
});
