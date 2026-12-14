import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import API, { errorMessage } from "../services/api";
import AuthShell from "../components/auth/AuthShell";

export function CheckEmail() {
  const [params] = useSearchParams();
  const email = params.get("email") || "";
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const resend = async () => {
    try {
      const { data } = await API.post("/auth/resend-verification", { email });
      setNotice(data.message);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <AuthShell
      title="CHECK YOUR EMAIL"
      subtitle={`We sent a verification link to ${email || "your email"}. It expires in 24 hours.`}
    >
      <p className="login-footer">Open the link to activate your account, then log in.</p>
      {notice && <p className="form-notice">{notice}</p>}
      {error && <p className="form-error">{error}</p>}
      {email && (
        <button type="button" className="btn btn-secondary btn-md" onClick={resend}>
          Resend email
        </button>
      )}
      <Link to="/login" className="btn btn-primary btn-lg">
        Go to login
      </Link>
    </AuthShell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [state, setState] = useState("ready"); // ready | busy | done | failed
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");

  // Verification needs a click: mail scanners that open links can't verify accounts
  const verify = async () => {
    setState("busy");
    try {
      const { data } = await API.post("/auth/verify-email", { token });
      setMessage(data.message);
      setState("done");
    } catch (err) {
      setMessage(errorMessage(err, "This link is invalid or has expired."));
      setState("failed");
    }
  };

  const resend = async (e) => {
    e.preventDefault();
    try {
      const { data } = await API.post("/auth/resend-verification", { email });
      setMessage(data.message);
    } catch (err) {
      setMessage(errorMessage(err));
    }
  };

  return (
    <AuthShell title="VERIFY EMAIL" subtitle="Confirm your email address to activate your Quvon account.">
      {state === "ready" || state === "busy" ? (
        <button className="btn btn-primary btn-lg" onClick={verify} disabled={!token || state === "busy"}>
          {state === "busy" ? "Verifying…" : "Verify my email"}
        </button>
      ) : null}
      {!token && <p className="form-error">This link is missing its token. Open the link from your email again.</p>}
      {state === "done" && (
        <>
          <p className="form-notice">{message}</p>
          <Link to="/login" className="btn btn-primary btn-lg">
            Log in
          </Link>
        </>
      )}
      {state === "failed" && (
        <form className="login-form" onSubmit={resend}>
          <p className="form-error">{message}</p>
          <input
            type="email"
            className="login-input"
            placeholder="Your email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary btn-md">
            Send a new link
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { data } = await API.post("/auth/forgot-password", { email: email.trim() });
      setSent(data.message);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="FORGOT PASSWORD" subtitle="Enter your account email and we'll send you a reset link.">
      {sent ? (
        <>
          <p className="form-notice">{sent}</p>
          <p className="login-footer">The link expires in 30 minutes.</p>
          <Link to="/login" className="btn btn-primary btn-lg">
            Back to login
          </Link>
        </>
      ) : (
        <form className="login-form" onSubmit={submit}>
          <input
            type="email"
            className="login-input"
            placeholder="Email Address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          {error && <p className="form-error">{error}</p>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !email.trim()}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
          <p className="login-footer">
            <Link to="/login" className="register-link">
              Back to login
            </Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const [form, setForm] = useState({ password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (form.password.length < 10) return setError("Password must be at least 10 characters.");
    if (form.password !== form.confirm) return setError("Passwords don't match.");
    setError("");
    setBusy(true);
    try {
      await API.post("/auth/reset-password", { token, newPassword: form.password });
      navigate("/login?reset=1", { replace: true });
    } catch (err) {
      setError(errorMessage(err, "This link is invalid or has expired."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="NEW PASSWORD" subtitle="Choose a new password for your Quvon account.">
      <form className="login-form" onSubmit={submit}>
        <input
          type="password"
          className="login-input"
          placeholder="New password (at least 10 characters)"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          autoComplete="new-password"
        />
        <input
          type="password"
          className="login-input"
          placeholder="Confirm new password"
          value={form.confirm}
          onChange={(e) => setForm({ ...form, confirm: e.target.value })}
          autoComplete="new-password"
        />
        {error && <p className="form-error">{error}</p>}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || !token}>
          {busy ? "Saving…" : "Set new password"}
        </button>
        <p className="login-footer">
          Your encryption keys come from your recovery phrase, not your password. If this browser doesn't
          have them, you'll be asked for the phrase after logging in.
        </p>
        <p className="login-footer">
          <Link to="/forgot-password" className="register-link">
            Need a new link?
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
