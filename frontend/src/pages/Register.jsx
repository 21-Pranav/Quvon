import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import API, { errorMessage } from "../services/api";
import RecoveryPhraseModal from "../components/auth/RecoveryPhraseModal";
import { deriveIdentity, generateRecoveryPhrase } from "../lib/crypto";
import { saveIdentity } from "../lib/keyring";
import "../styles/Register.css";

const USERNAME_RE = /^[a-z0-9_]{3,32}$/;

function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ username: "", email: "", password: "", confirm: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [modalPhrase, setModalPhrase] = useState(null);
  const [registeredEmail, setRegisteredEmail] = useState("");

  const handleChange = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  const validate = () => {
    if (!USERNAME_RE.test(form.username)) return "Username: 3–32 lowercase letters, digits or underscores.";
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return "Enter a valid email address.";
    if (form.password.length < 10) return "Password must be at least 10 characters.";
    if (form.password !== form.confirm) return "Passwords don't match.";
    return "";
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    setLoading(true);
    try {
      const recoveryPhrase = generateRecoveryPhrase();
      const identity = await deriveIdentity(recoveryPhrase);
      await API.post("/auth/register", {
        username: form.username,
        email: form.email.trim(),
        password: form.password,
        publicKey: identity.publicKey,
        signPublicKey: identity.signPublicKey,
      });
      // Keep the private keys on this device (encrypted); the phrase is shown once and not stored
      await saveIdentity(form.username, identity);
      setRegisteredEmail(form.email.trim());
      setModalPhrase(recoveryPhrase);
    } catch (err) {
      console.error(err);
      setError(errorMessage(err, "Registration failed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const handleModalConfirm = () => {
    setModalPhrase(null);
    navigate(`/check-email?email=${encodeURIComponent(registeredEmail)}`, { replace: true });
  };

  return (
    <div className="register-container">
      <Link to="/" className="back-home btn btn-primary btn-md">
        ← Back to Landing
      </Link>

      <div className="register-card">
        <h1 className="register-title">REGISTER</h1>
        <p className="register-subtitle">
          Join Quvon and set up secure post-quantum encrypted communication.
        </p>

        <form className="register-form" onSubmit={handleRegister} noValidate>
          <input
            type="text"
            placeholder="Username (lowercase)"
            name="username"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })}
            className="register-input"
            autoComplete="username"
          />
          <input
            type="email"
            placeholder="Email Address"
            name="email"
            value={form.email}
            onChange={handleChange}
            className="register-input"
            autoComplete="email"
          />
          <input
            type="password"
            placeholder="Password (at least 10 characters)"
            name="password"
            value={form.password}
            onChange={handleChange}
            className="register-input"
            autoComplete="new-password"
          />
          <input
            type="password"
            placeholder="Confirm password"
            name="confirm"
            value={form.confirm}
            onChange={handleChange}
            className="register-input"
            autoComplete="new-password"
          />

          {error && <p className="form-error" role="alert">{error}</p>}

          <button type="submit" disabled={loading} className="btn btn-primary btn-lg">
            {loading ? "Generating Quantum Identity..." : "Create Secure Account"}
          </button>

          <p className="register-footer">
            Already have an account?{" "}
            <Link to="/login" className="login-link">
              Login
            </Link>
          </p>
        </form>
      </div>

      {modalPhrase && <RecoveryPhraseModal phrase={modalPhrase} onConfirm={handleModalConfirm} />}
    </div>
  );
}

export default Register;
