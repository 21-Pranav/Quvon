import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import API, { errorCode, errorMessage } from "../services/api";
import { useAuth } from "../context/AuthContext";
import "../styles/Login.css";

function Login() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { login } = useAuth();
  const [form, setForm] = useState({ email: "", password: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(
    params.get("signedOut") ? "You were signed out because your password changed." : ""
  );
  const [unverified, setUnverified] = useState(false);

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    setUnverified(false);
    setLoading(true);
    try {
      await login(form.email.trim(), form.password);
      const next = params.get("next");
      navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard", { replace: true });
    } catch (err) {
      if (errorCode(err) === "email_not_verified") setUnverified(true);
      setError(errorMessage(err, "Login failed"));
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    try {
      const { data } = await API.post("/auth/resend-verification", { email: form.email.trim() });
      setNotice(data.message);
      setError("");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="login-container">
      <Link to="/" className="back-home btn btn-primary btn-md">
        ← Back to Landing
      </Link>

      <div className="login-card">
        <h1 className="login-title">LOGIN</h1>
        <p className="login-subtitle">Access your secure quantum-resistant workspace.</p>

        <form className="login-form" onSubmit={handleLogin} noValidate>
          <input
            type="email"
            placeholder="Email Address"
            name="email"
            value={form.email}
            onChange={handleChange}
            className="login-input"
            autoComplete="email"
            required
          />
          <input
            type="password"
            placeholder="Password"
            name="password"
            value={form.password}
            onChange={handleChange}
            className="login-input"
            autoComplete="current-password"
            required
          />

          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-notice" role="status">{notice}</p>}
          {unverified && (
            <button type="button" className="btn btn-secondary btn-md" onClick={resend}>
              Resend verification email
            </button>
          )}

          <button type="submit" className="btn btn-primary btn-lg" disabled={loading}>
            {loading ? "Authenticating..." : "Secure Login"}
          </button>

          <p className="login-footer">
            <Link to="/forgot-password" className="register-link">
              Forgot password?
            </Link>
          </p>
          <p className="login-footer">
            Don’t have an account?
            <Link to="/register" className="register-link">
              Register
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}

export default Login;
