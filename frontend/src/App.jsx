import { Navigate, Outlet, createBrowserRouter } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext.jsx";
import { ToastProvider } from "./ui";
import AppShell from "./components/AppShell.jsx";
import ProtectedRoute, { PublicOnlyRoute } from "./components/ProtectedRoute.jsx";
import Login from "./pages/Login.jsx";
import Signup from "./pages/Signup.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Templates from "./pages/Templates.jsx";
import SiteEditor from "./pages/SiteEditor.jsx";
import Settings from "./pages/Settings.jsx";
import { NotFound, ServerError, Unauthorized } from "./pages/ErrorPages.jsx";

// The data router is used (instead of <BrowserRouter>) so the planner can block navigation while there are
// unsaved changes (useBlocker).
function Root() {
  return (
    <AuthProvider>
      <ToastProvider>
        <Outlet />
      </ToastProvider>
    </AuthProvider>
  );
}

export const routes = [
  {
    element: <Root />,
    errorElement: <ServerError />,
    children: [
      { path: "/", element: <Navigate to="/dashboard" replace /> },
      {
        element: <PublicOnlyRoute />,
        children: [
          { path: "/login", element: <Login /> },
          { path: "/signup", element: <Signup /> },
        ],
      },
      // reachable whether or not someone is logged in (the link comes from an email)
      { path: "/forgot-password", element: <ForgotPassword /> },
      { path: "/reset-password", element: <ResetPassword /> },
      {
        element: <ProtectedRoute />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: "/dashboard", element: <Dashboard /> },
              { path: "/templates", element: <Templates /> },
              { path: "/settings", element: <Settings /> },
            ],
          },
          {
            // the planner uses the whole window and starts with the sidebar as an icon rail
            element: <AppShell fill collapseByDefault />,
            children: [
              { path: "/project/:projectId", element: <ProjectRedirect /> },
              { path: "/project/:projectId/site", element: <SiteEditor /> },
            ],
          },
          { path: "/unauthorized", element: <Unauthorized /> },
        ],
      },
      { path: "*", element: <NotFound /> },
    ],
  },
];

function ProjectRedirect() {
  return <Navigate to="site" replace />;
}

export const router = createBrowserRouter(routes);
