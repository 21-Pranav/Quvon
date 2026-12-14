import { useState } from "react";
import API, { errorMessage } from "../../services/api";
import { session } from "../../services/session";
import { useAuth } from "../../context/AuthContext";

/** Change password and delete account. */
export default function AccountPanel({ onSignedOut }) {
  const { user, logout } = useAuth();
  const [pw, setPw] = useState({ current: "", next: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const changePassword = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (pw.next.length < 10) return setError("New password must be at least 10 characters.");
    setBusy(true);
    try {
      const { data } = await API.post("/auth/change-password", {
        currentPassword: pw.current,
        newPassword: pw.next,
      });
      session.set(data);
      setPw({ current: "", next: "" });
      setNotice("Password changed. Other devices were signed out.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    const password = window.prompt(
      "Deleting your account removes your rooms, messages and files. This can't be undone.\n\nEnter your password to confirm:"
    );
    if (!password) return;
    try {
      await API.delete("/auth/me", { data: { password } });
      await logout({ forgetThisDevice: true });
      onSignedOut();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <section className="panel panel--info">
      <div className="panel__header">
        <div className="panel__header-text">
          <span className="panel__label">// ACCOUNT</span>
          <h2 className="panel__title">{user.email}</h2>
        </div>
      </div>
      <form className="login-form" onSubmit={changePassword} style={{ padding: "var(--space-5)" }}>
        <input
          type="password"
          className="login-input"
          placeholder="Current password"
          value={pw.current}
          onChange={(e) => setPw({ ...pw, current: e.target.value })}
          autoComplete="current-password"
        />
        <input
          type="password"
          className="login-input"
          placeholder="New password (at least 10 characters)"
          value={pw.next}
          onChange={(e) => setPw({ ...pw, next: e.target.value })}
          autoComplete="new-password"
        />
        {error && <p className="form-error">{error}</p>}
        {notice && <p className="form-notice">{notice}</p>}
        <div className="room-actions">
          <button type="submit" className="btn btn-secondary btn-md" disabled={busy || !pw.current || !pw.next}>
            Change password
          </button>
          <button type="button" className="btn btn-danger btn-md" onClick={deleteAccount}>
            Delete account
          </button>
        </div>
      </form>
    </section>
  );
}
