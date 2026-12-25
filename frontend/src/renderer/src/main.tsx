import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";

import { AuthGate } from "@/components/auth/AuthGate";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { router } from "@/router";
import { StoreProvider } from "@/stores/context";
import "@/i18n";
import "@/index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <StoreProvider>
        <AuthGate>
          <RouterProvider router={router} />
        </AuthGate>
      </StoreProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
