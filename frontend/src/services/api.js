import axios from "axios";

export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8080/api";

// The login session is an HttpOnly cookie that JavaScript cannot read; the browser attaches it automatically.
// The only thing kept here is the per-session CSRF token, in memory (never in localStorage/sessionStorage).
// It is not a credential: it is useless without the cookie and is re-fetched from /auth/me on every page load.
let csrfToken = null;
let unauthorizedHandler = null;

export function setCsrfToken(token) {
  csrfToken = token;
}

/** AuthContext registers here to be told when the server says the session is gone (expired, logged out elsewhere). */
export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

const api = axios.create({ baseURL: API_URL, withCredentials: true });

const SAFE_METHODS = ["get", "head", "options"];
const AUTH_PATHS = ["/auth/login", "/auth/signup", "/auth/me", "/auth/logout", "/auth/forgot-password", "/auth/reset-password"];

api.interceptors.request.use((config) => {
  const method = (config.method || "get").toLowerCase();
  if (!SAFE_METHODS.includes(method) && csrfToken) {
    config.headers["X-CSRF-Token"] = csrfToken;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { response, config } = error;

    // CSRF token out of date (e.g. the server restarted): fetch a fresh one once and repeat the request
    if (response?.status === 403 && response.data?.code === "CSRF_INVALID" && config && !config._csrfRetried) {
      config._csrfRetried = true;
      try {
        const me = await api.get("/auth/me");
        setCsrfToken(me.data.csrfToken);
        return api(config);
      } catch {
        // fall through to the original error
      }
    }

    if (response?.status === 401 && config && !AUTH_PATHS.some((path) => config.url?.startsWith(path))) {
      unauthorizedHandler?.();
    }
    return Promise.reject(error);
  }
);

/** A message that is safe to show to the user for any failed request. */
export function errorMessage(error, fallback = "Something went wrong. Please try again.") {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.response?.status >= 500) return "The server had a problem. Please try again in a moment.";
  if (error?.code === "ERR_NETWORK" || (error?.request && !error?.response)) {
    return "Cannot reach the server. Check your connection and try again.";
  }
  return fallback;
}

export default api;
