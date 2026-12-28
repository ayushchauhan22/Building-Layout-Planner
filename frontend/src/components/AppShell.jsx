import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Building2, LayoutDashboard, LayoutTemplate, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Settings, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { DropdownMenu, IconButton, Tooltip } from "../ui";

const NAV = [
  { to: "/dashboard", label: "Projects", icon: LayoutDashboard },
  { to: "/templates", label: "Templates", icon: LayoutTemplate },
  { to: "/settings", label: "Settings", icon: Settings },
];

// The planner has no top bar of its own: its toolbar carries the menu button (small screens) and the account menu,
// which it reaches through this context.
const ShellContext = createContext({ openDrawer: () => {}, drawerOpen: false });
export const useShell = () => useContext(ShellContext);

/** Account menu (profile, settings, log out): a small avatar button, used by the top bar and the planner toolbar. */
export function AccountMenu({ compact = false }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <DropdownMenu
      trigger={
        <button type="button" className={`user-button ${compact ? "user-button--compact" : ""}`} aria-label="Account menu" title={user?.name}>
          <span className="user-button__avatar" aria-hidden="true">
            {(user?.name || "?").charAt(0).toUpperCase()}
          </span>
          {!compact && <span className="user-button__name">{user?.name}</span>}
        </button>
      }
      items={[
        { heading: user?.email },
        { label: "Settings", icon: Settings, onSelect: () => navigate("/settings") },
        { separator: true },
        { label: "Log out", icon: LogOut, onSelect: handleLogout },
      ]}
    />
  );
}

/** Opens the navigation drawer on small screens (the sidebar is an icon rail on large ones). */
export function ShellMenuButton() {
  const { openDrawer, drawerOpen } = useShell();
  return <IconButton className="topbar__menu" label="Open menu" icon={Menu} onClick={openDrawer} aria-expanded={drawerOpen} aria-controls="app-sidebar" />;
}

const STORAGE_KEY = "bp.sidebar.collapsed"; // a UI preference only - nothing about the session

function readPreference() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === null ? null : value === "true";
  } catch {
    return null;
  }
}

/**
 * Authenticated layout: collapsible sidebar (icon rail with tooltips) on desktop,
 * slide-over drawer with overlay on small screens, and a top bar with the user menu.
 * Routes can set `handle: { fill: true, collapseByDefault: true }` (the planner does) via the `fill` prop.
 */
export default function AppShell({ fill = false, collapseByDefault = false }) {
  const location = useLocation();
  const [preference, setPreference] = useState(readPreference);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef(null);
  const menuButtonRef = useRef(null);

  const collapsed = preference ?? collapseByDefault;

  function toggleCollapsed() {
    const next = !collapsed;
    setPreference(next);
    try {
      localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // storage unavailable (private mode): the toggle still works for this visit
    }
  }

  // Close the drawer on navigation, and on Escape; move focus into it when it opens
  useEffect(() => setDrawerOpen(false), [location.pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    drawerRef.current?.querySelector("a, button")?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  return (
    <ShellContext.Provider value={{ openDrawer: () => setDrawerOpen(true), drawerOpen }}>
    <div className={`shell ${fill ? "shell--fill" : ""}`} data-collapsed={collapsed} data-drawer={drawerOpen ? "open" : "closed"}>
      {drawerOpen && <div className="shell__overlay" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}

      <aside id="app-sidebar" ref={drawerRef} className="sidebar" aria-label="Main navigation">
        <div className="sidebar__top">
          <Link to="/dashboard" className="sidebar__brand" aria-label="Building Planner home">
            <Building2 size={22} aria-hidden="true" />
            <span className="sidebar__brand-text">Building Planner</span>
          </Link>
          <IconButton className="sidebar__close" label="Close menu" icon={X} onClick={() => setDrawerOpen(false)} />
        </div>

        <nav className="sidebar__nav">
          {NAV.map(({ to, label, icon: Icon }) => {
            const link = (
              <NavLink key={to} to={to} className="sidebar__link" aria-label={collapsed ? label : undefined}>
                <Icon size={18} aria-hidden="true" />
                <span className="sidebar__label">{label}</span>
              </NavLink>
            );
            return collapsed ? (
              <Tooltip key={to} label={label} side="right">
                {link}
              </Tooltip>
            ) : (
              link
            );
          })}
        </nav>

        <div className="sidebar__bottom">
          <IconButton
            className="sidebar__collapse"
            label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            tooltipSide="right"
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-controls="app-sidebar"
          />
        </div>
      </aside>

      <div className="shell__main">
        {!fill && (
          <header className="topbar">
            <IconButton
              ref={menuButtonRef}
              className="topbar__menu"
              label="Open menu"
              icon={Menu}
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
              aria-controls="app-sidebar"
            />
            <div className="topbar__spacer" />
            <AccountMenu />
          </header>
        )}

        <main className={`shell__content ${fill ? "shell__content--fill" : ""}`}>
          <Outlet />
        </main>
      </div>
    </div>
    </ShellContext.Provider>
  );
}

/** Title + actions row used at the top of every normal page. */
export function PageHeader({ title, description, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-header__title">{title}</h1>
        {description && <p className="muted page-header__description">{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </div>
  );
}
