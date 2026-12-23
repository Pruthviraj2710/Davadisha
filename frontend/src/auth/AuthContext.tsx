import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { fetchCurrentAuthUser, loginAccount, registerAccount } from "@/lib/api";
import type { AuthUser } from "@/types/medicine";

const AUTH_TOKEN_STORAGE_KEY = "davadisha_auth_jwt";
const LEGACY_ADMIN_TOKEN_STORAGE_KEY = "davadisha_admin_jwt";

function readStoredToken(): string | null {
  try {
    return (
      window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY) ||
      window.sessionStorage.getItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

function persistToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
      window.sessionStorage.removeItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY);
    } else {
      window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(LEGACY_ADMIN_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or sandbox restrictions cleanly
  }
}

interface AuthContextValue {
  token: string | null;
  user: AuthUser | null;
  authLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => readStoredToken());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => Boolean(readStoredToken()));
  const verifiedTokenRef = useRef<string | null>(null);

  const logout = useCallback(() => {
    verifiedTokenRef.current = null;
    persistToken(null);
    setToken(null);
    setUser(null);
    setAuthLoading(false);
  }, []);

  useEffect(() => {
    if (!token) {
      verifiedTokenRef.current = null;
      setUser(null);
      setAuthLoading(false);
      return;
    }
    if (verifiedTokenRef.current === token) {
      setAuthLoading(false);
      return;
    }

    const controller = new AbortController();
    setAuthLoading(true);

    fetchCurrentAuthUser(token, controller.signal)
      .then((verifiedUser) => {
        if (controller.signal.aborted) return;
        verifiedTokenRef.current = token;
        setUser(verifiedUser);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        verifiedTokenRef.current = null;
        persistToken(null);
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setAuthLoading(false);
        }
      });

    return () => controller.abort();
  }, [token]);

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const res = await loginAccount(email.trim(), password);
    verifiedTokenRef.current = res.access_token;
    persistToken(res.access_token);
    setToken(res.access_token);
    setUser(res.user);
    setAuthLoading(false);
    return res.user;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string): Promise<AuthUser> => {
    const res = await registerAccount(name.trim(), email.trim(), password);
    verifiedTokenRef.current = res.access_token;
    persistToken(res.access_token);
    setToken(res.access_token);
    setUser(res.user);
    setAuthLoading(false);
    return res.user;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      authLoading,
      isAuthenticated: Boolean(token && user),
      isAdmin: Boolean(token && user && user.role === "admin"),
      login,
      register,
      logout,
    }),
    [token, user, authLoading, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return ctx;
}
