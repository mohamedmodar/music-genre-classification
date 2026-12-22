import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type Credentials, type User } from "@/api";
import { session } from "@/api/session";

type AuthState =
  | { status: "loading"; user: null }
  | { status: "signedOut"; user: null }
  | { status: "signedIn"; user: User };

interface AuthContextValue {
  state: AuthState;
  login(c: Credentials): Promise<void>;
  register(c: Credentials): Promise<void>;
  logout(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading", user: null });
  const queryClient = useQueryClient();

  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    let cancelled = false;
    api.refresh()
      .then(({ user }) => !cancelled && setState({ status: "signedIn", user }))
      .catch(() => !cancelled && setState({ status: "signedOut", user: null }));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () =>
      session.onExpired(() => {
        queryClient.clear();
        setState({ status: "signedOut", user: null });
      }),
    [queryClient],
  );

  const login = useCallback(async (c: Credentials) => {
    const { user } = await api.login(c);
    setState({ status: "signedIn", user });
  }, []);

  const register = useCallback(async (c: Credentials) => {
    const { user } = await api.register(c);
    setState({ status: "signedIn", user });
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      queryClient.clear();
      setState({ status: "signedOut", user: null });
    }
  }, [queryClient]);

  const value = useMemo(() => ({ state, login, register, logout }), [state, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
