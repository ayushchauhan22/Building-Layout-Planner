import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { errorMessage } from "../services/api";
import { Button, ErrorNotice, Field, Input } from "../ui";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(email, password);
      const from = location.state?.from;
      navigate(from ? `${from.pathname}${from.search || ""}` : "/dashboard", { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Login failed"));
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Log in to open your projects.">
      {params.get("reset") && !error && (
        <div className="notice" role="status">
          Your password was changed. Log in with the new one.
        </div>
      )}
      {params.get("expired") && !error && (
        <div className="notice" role="status">
          Your session has ended. Please log in again.
        </div>
      )}
      <ErrorNotice>{error}</ErrorNotice>
      <form onSubmit={handleSubmit} noValidate={false}>
        <Field label="Email">
          {(a11y) => <Input {...a11y} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />}
        </Field>
        <Field label="Password">
          {(a11y) => (
            <Input {...a11y} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          )}
        </Field>
        <Button type="submit" variant="primary" block loading={busy}>
          Log in
        </Button>
        <p className="muted auth-alt">
          <Link to="/forgot-password">Forgot your password?</Link>
        </p>
      </form>
      <p className="muted auth-alt">
        Don't have an account? <Link to="/signup">Sign up</Link>
      </p>
    </AuthLayout>
  );
}
