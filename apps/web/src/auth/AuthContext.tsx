import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, ApiError, setUnauthorizedHandler } from "../lib/api";
import type { Me, Permission } from "../lib/types";

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  /** UI convenience only — the server enforces every permission independently. */
  can: (p: Permission) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

/** Applies the tenant's accent colour to the whole UI. */
function applyBranding(me: Me | null) {
  const root = document.documentElement;
  if (me) root.style.setProperty("--accent", me.org.branding.accentColor);
  else root.style.removeProperty("--accent");
  document.title = me ? `${me.org.branding.displayName} · Change Desk` : "Project Change Desk";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get<Me>("/auth/me");
      setMe(data);
      applyBranding(data);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 401) {
        setMe(null);
        applyBranding(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null);
      applyBranding(null);
    });
    void refresh();
  }, [refresh]);

  const login = async (email: string, password: string) => {
    await api.post("/auth/login", { email, password });
    await refresh();
  };
  const logout = async () => {
    await api.post("/auth/logout").catch(() => undefined);
    setMe(null);
    applyBranding(null);
  };
  const can = (p: Permission) => !!me?.permissions.includes(p);

  return <AuthContext.Provider value={{ me, loading, login, logout, refresh, can }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
