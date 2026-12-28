import { Building2 } from "lucide-react";

// Two-column layout for login/signup: short product blurb + the form
export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="auth-shell">
      <div className="auth-brand">
        <div className="auth-brand__logo">
          <Building2 size={22} aria-hidden="true" />
          Building Planner
        </div>
        <h1>Plan apartment blocks on your site.</h1>
        <p>Place buildings, rotate them, see every apartment in 2D and 3D, and catch collisions as you drag.</p>
      </div>
      <main className="auth-form">
        <div className="auth-box">
          <h2>{title}</h2>
          <p className="muted">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
