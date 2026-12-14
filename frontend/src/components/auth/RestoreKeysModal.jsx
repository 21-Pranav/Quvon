import { useState } from "react";
import { restoreIdentity } from "../../lib/keyring";
import { isValidRecoveryPhrase } from "../../lib/crypto";
import "../../styles/RecoveryPhraseModal.css";

/** Shown when this browser doesn't hold the user's private keys (new device, cleared data, after a reset). */
export default function RestoreKeysModal({ user, onRestored, onCancel }) {
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!isValidRecoveryPhrase(phrase)) {
      setError("That isn't a valid 12-word recovery phrase. Check the spelling and order.");
      return;
    }
    setBusy(true);
    try {
      await restoreIdentity(user, phrase);
      setPhrase("");
      onRestored();
    } catch (err) {
      setError(
        err.message === "phrase_mismatch"
          ? "This phrase doesn't belong to this account."
          : "Couldn't restore your keys. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rpm-overlay" role="dialog" aria-modal="true" aria-labelledby="restore-title">
      <form className="rpm-dialog" onSubmit={submit}>
        <div className="rpm-header">
          <div className="rpm-header-tag" id="restore-title">RESTORE YOUR KEYS</div>
          <div className="rpm-warn-badge">NEW DEVICE</div>
        </div>
        <div className="rpm-body">
          <p className="rpm-desc">
            This browser doesn't have your private keys yet. Enter the 12-word recovery phrase you saved
            when you created your account. It stays on this device and is never sent to the server.
          </p>
          <textarea
            className="rpm-phrase-input"
            rows={3}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder="word1 word2 word3 …"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck="false"
            aria-label="Recovery phrase"
          />
          {error && <p className="form-error">{error}</p>}
          <p className="rpm-desc rpm-desc--small">
            Lost your phrase? You can still use your account, but you won't be able to read rooms you
            joined before until a room owner adds you again.
          </p>
        </div>
        <div className="rpm-footer">
          <button type="button" className="btn btn-secondary btn-md" onClick={onCancel}>
            Log out
          </button>
          <button type="submit" className="rpm-confirm-btn" disabled={busy || !phrase.trim()}>
            {busy ? "Restoring…" : "Restore keys →"}
          </button>
        </div>
      </form>
    </div>
  );
}
