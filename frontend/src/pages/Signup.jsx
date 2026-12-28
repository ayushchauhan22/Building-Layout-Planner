import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AuthLayout from "../components/AuthLayout.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { errorMessage } from "../services/api";
import { Button, ErrorNotice, Field, Input } from "../ui";

export default function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signup(name, email, password);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(errorMessage(err, "Signup failed"));
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Create your account" subtitle="Start planning your first site.">
      <ErrorNotice>{error}</ErrorNotice>
      <form onSubmit={handleSubmit}>
        <Field label="Name">
          {(a11y) => <Input {...a11y} type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />}
        </Field>
        <Field label="Email">
          {(a11y) => <Input {...a11y} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          {(a11y) => (
            <Input {...a11y} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
          )}
        </Field>
        <Button type="submit" variant="primary" block loading={busy}>
          Sign up
        </Button>
      </form>
      <p className="muted auth-alt">
        Already have an account? <Link to="/login">Log in</Link>
      </p>
    </AuthLayout>
  );
}
