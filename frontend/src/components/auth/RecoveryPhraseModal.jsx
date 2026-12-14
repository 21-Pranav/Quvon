import { useMemo, useState } from "react";
import "../../styles/RecoveryPhraseModal.css";

const CHECK_POSITIONS = [2, 6, 10]; // words 3, 7 and 11

function RecoveryPhraseModal({ phrase, onConfirm }) {
  const words = useMemo(() => phrase.split(" "), [phrase]);
  const [copied, setCopied] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [step, setStep] = useState("show");
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState("");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(phrase);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the user can select the text */
    }
  };

  const check = () => {
    const ok = CHECK_POSITIONS.every((i) => (answers[i] || "").trim().toLowerCase() === words[i]);
    if (!ok) {
      setError("Those words don't match. Look at your saved phrase and try again.");
      return;
    }
    onConfirm();
  };

  return (
    <div className="rpm-overlay" role="dialog" aria-modal="true">
      <div className="rpm-dialog">
        <div className="rpm-header">
          <div className="rpm-header-tag">RECOVERY PHRASE</div>
          <div className="rpm-warn-badge">⚠ SAVE THIS NOW</div>
        </div>

        {step === "show" ? (
          <div className="rpm-body">
            <p className="rpm-desc">
              Your private keys are created from this phrase. You'll need it to use Quvon on another
              device or after a password reset. It <strong>is not stored anywhere</strong> and can't be
              recovered if you lose it.
            </p>
            <div className="rpm-phrase-block">
              <div className="rpm-phrase-label">RECOVERY PHRASE</div>
              <ol className="rpm-word-grid">
                {words.map((w, i) => (
                  <li key={i}>
                    <span>{i + 1}</span>
                    {w}
                  </li>
                ))}
              </ol>
              <div className="rpm-copy-row">
                <span className="rpm-copy-hint">Write it down or keep it in a password manager</span>
                <button className={`rpm-copy-btn${copied ? " copied" : ""}`} onClick={handleCopy}>
                  {copied ? "✓ COPIED" : "COPY PHRASE"}
                </button>
              </div>
            </div>
            <label className="rpm-ack">
              <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              <span>I have saved my recovery phrase in a secure place</span>
            </label>
          </div>
        ) : (
          <div className="rpm-body">
            <p className="rpm-desc">To make sure it's saved, type these words from your phrase.</p>
            {CHECK_POSITIONS.map((i) => (
              <label key={i} className="rpm-check-row">
                <span>Word #{i + 1}</span>
                <input
                  className="login-input"
                  value={answers[i] || ""}
                  onChange={(e) => setAnswers({ ...answers, [i]: e.target.value })}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck="false"
                />
              </label>
            ))}
            {error && <p className="form-error">{error}</p>}
          </div>
        )}

        <div className="rpm-footer">
          {step === "show" ? (
            <>
              <span className="rpm-footer-note">// CONFIRM BEFORE CONTINUING</span>
              <button className="rpm-confirm-btn" onClick={() => setStep("check")} disabled={!acknowledged}>
                NEXT →
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-secondary btn-md" onClick={() => setStep("show")}>
                ← Show phrase
              </button>
              <button className="rpm-confirm-btn" onClick={check}>
                CONTINUE →
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default RecoveryPhraseModal;
