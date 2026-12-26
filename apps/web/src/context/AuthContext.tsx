/**
 * Authentication context providing user state and auth actions.
 *
 * On mount, the provider attempts to refresh the session using the httpOnly
 * refresh-token cookie (sent automatically by the browser). This lets sessions
 * survive page reloads without requiring re-login.
 */
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { api, waitForPendingRefreshes, type AuthUser } from "../api";
import {
  beginSessionTransition,
  getAccessToken,
  getSessionVersion,
  setTokens,
  clearTokens,
  onSessionExpired,
} from "../auth-storage";
import { useQueryClient } from "@tanstack/react-query";

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, name: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Guard against React StrictMode double-invoking the effect.
  // The refresh endpoint uses atomic token rotation — a second concurrent
  // request with the same jti would be rejected as already-consumed.
  const refreshAttempted = useRef(false);
  const pendingLogout = useRef<Promise<void> | null>(null);

  // Attempt to restore session on mount via httpOnly cookie
  useEffect(() => {
    if (refreshAttempted.current) return;
    refreshAttempted.current = true;

    async function restoreSession() {
      let version = getSessionVersion();
      try {
        const { data } = await api.refreshTokens();
        if (version !== getSessionVersion()) return;
        setTokens(data.accessToken, { newSession: true });
        version = getSessionVersion();
        const { data: me } = await api.getMe(data.accessToken);
        if (version === getSessionVersion()) setUser(me);
      } catch {
        // Refresh token invalid/expired — require re-login
        if (version === getSessionVersion()) clearTokens();
      } finally {
        setIsLoading(false);
      }
    }

    void restoreSession();
  }, []);

  // Listen for session-expired events fired from fetchJson
  // when a background 401-refresh cycle fails.
  useEffect(() => {
    return onSessionExpired(() => {
      queryClient.clear();
      setUser(null);
    });
  }, [queryClient]);

  const login = useCallback(
    async (email: string, password: string) => {
      const endTransition = beginSessionTransition();
      try {
        await Promise.all([pendingLogout.current, waitForPendingRefreshes()]);
        const { data } = await api.login(email, password);
        queryClient.clear();
        setTokens(data.accessToken, { newSession: true });
        setUser(data.user);
      } finally {
        endTransition();
      }
    },
    [queryClient],
  );

  const register = useCallback(
    async (email: string, name: string, password: string) => {
      const endTransition = beginSessionTransition();
      try {
        await Promise.all([pendingLogout.current, waitForPendingRefreshes()]);
        const { data } = await api.register(email, name, password);
        queryClient.clear();
        setTokens(data.accessToken, { newSession: true });
        setUser(data.user);
      } finally {
        endTransition();
      }
    },
    [queryClient],
  );

  const logout = useCallback(() => {
    const token = getAccessToken();
    const logoutRequest = api.logout(token).catch((error: unknown) => {
      console.warn("Server-side logout failed", error);
    });
    pendingLogout.current = logoutRequest;
    clearTokens();
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      login,
      register,
      logout,
    }),
    [user, isLoading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
