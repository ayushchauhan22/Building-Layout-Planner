import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { PageLoader } from "../ui";

/** Layout route: everything inside needs a login. Unauthenticated visitors are sent to /login and back again. */
export default function ProtectedRoute() {
  const { status, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === "loading") return <PageLoader label="Checking your session..." />;
  if (status === "anon") {
    return <Navigate to={sessionExpired ? "/login?expired=1" : "/login"} replace state={{ from: location }} />;
  }
  return <Outlet />;
}

/** Login / signup pages: logged-in users go straight to the app. */
export function PublicOnlyRoute() {
  const { status } = useAuth();
  if (status === "loading") return <PageLoader />;
  if (status === "authed") return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
