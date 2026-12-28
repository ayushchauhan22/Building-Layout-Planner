import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as authService from "../services/authService";
import { onUnauthorized } from "../services/api";

const AuthContext = createContext(null);

// Who is logged in is decided by the server: on every page load we ask /auth/me. Nothing about the
// session (token, user, flags) is written to localStorage or sessionStorage.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | authed | anon
  const [sessionExpired, setSessionExpired] = useState(false);
  const statusRef = useRef(status);
  statusRef.current = status;

  useEffect(() => {
    // The server answered 401 to a normal request: the session expired or was ended elsewhere
    onUnauthorized(() => {
      if (statusRef.current === "authed") setSessionExpired(true);
      setUser(null);
      setStatus("anon");
    });

    let cancelled = false;
    authService
      .fetchCurrentUser()
      .then((current) => {
        if (cancelled) return;
        setUser(current);
        setStatus("authed");
      })
      .catch(() => !cancelled && setStatus("anon"));
    return () => {
      cancelled = true;
      onUnauthorized(null);
    };
  }, []);

  const start = useCallback((current) => {
    setUser(current);
    setSessionExpired(false);
    setStatus("authed");
    return current;
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      sessionExpired,
      login: async (email, password) => start(await authService.login(email, password)),
      signup: async (name, email, password) => start(await authService.signup(name, email, password)),
      logout: async () => {
        try {
          await authService.logout();
        } finally {
          setSessionExpired(false);
          setUser(null);
          setStatus("anon");
        }
      },
      updateProfile: async (name) => setUser(await authService.updateProfile(name)),
      changePassword: async (current, next) => setUser(await authService.changePassword(current, next)),
    }),
    [user, status, sessionExpired, start]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
