import { createContext, useCallback, useEffect, useState, type ReactNode } from "react";

import {
  type AuthState,
  beginLogin,
  completeLogin,
  currentState,
  hasRedirectParams,
  logout as svcLogout,
} from "@/auth/service";

export interface AuthContextValue extends AuthState {
  booting: boolean;
  error: string | null;
  login: () => Promise<void>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => currentState());
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function boot(): Promise<void> {
      if (state.enabled && hasRedirectParams()) {
        try {
          await completeLogin();
        } catch (err) {
          if (!cancelled) setError(err instanceof Error ? err.message : "Échec de connexion.");
        }
      }
      if (!cancelled) {
        setState(currentState());
        setBooting(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
    // Exécuté une fois au montage (gestion du retour de redirection).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(async () => {
    setError(null);
    await beginLogin(); // redirige : la promesse ne se résout pas vraiment
  }, []);

  const logout = useCallback(() => {
    svcLogout();
    setState(currentState());
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, booting, error, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
