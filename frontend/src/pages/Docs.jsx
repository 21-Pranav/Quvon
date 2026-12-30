import { Link } from "react-router-dom";
import Navbar from "../components/layout/Navbar";
import Footer from "../components/layout/Footer";
import { session } from "../services/session";
import "../styles/Docs.css";

const sections = [
  {
    id: "getting-started",
    title: "Getting started",
    summary: "Create an account, verify your email, and sign in.",
    steps: [
      {
        title: "Create your account",
        body: "Select Register, then complete the form.",
        points: ["Enter a username", "Enter your email address", "Choose a password"],
      },
      {
        title: "Save your recovery phrase",
        body: "Quvon shows a 12-word recovery phrase once. Store it safely.",
        points: [
          "Write the phrase on paper and keep it offline",
          "Quvon does not store the phrase",
          "Without it, your encrypted history cannot be restored on a new device",
        ],
      },
      {
        title: "Verify your email",
        body: "Open the verification email and select the link.",
        points: ["The link works once", "The link expires after 24 hours"],
      },
      {
        title: "Sign in",
        body: "Sign in with your email address and password.",
      },
    ],
    note: "Forgot your password? Select Forgot password on the sign-in page. The reset link expires after 30 minutes.",
  },
  {
    id: "rooms",
    title: "Rooms and the room ID",
    summary: "Create rooms, invite members, and manage access.",
    steps: [
      {
        title: "Create a room",
        body: "Open the dashboard and create a new room.",
      },
      {
        title: "Invite members",
        body: "Share the room ID with the person you want to invite.",
        points: [
          "They send a join request",
          "The room owner approves or declines the request",
        ],
      },
      {
        title: "Copy the room ID",
        body: "Each room ID starts with QS- and has 6 to 12 letters or numbers.",
        points: [
          "Open the room",
          "Select COPY ROOM ID at the top right of the chat panel",
          "COPIED ✓ confirms the ID is on your clipboard",
        ],
      },
      {
        title: "Remove a member",
        body: "Only the room owner can remove a member.",
        points: [
          "Quvon rotates the room key",
          "The removed member cannot read new messages",
        ],
      },
    ],
  },
];

const troubleshooting = [
  {
    problem: "The first load is slow",
    solution: "The service sleeps when idle. Wait up to about 50 seconds for the first load.",
  },
  {
    problem: "The page shows an older design",
    solution: "Press Ctrl+Shift+R to reload without the cache.",
  },
  {
    problem: "Registration fails",
    solution: "Try again. If it keeps failing, contact the Quvon team.",
  },
  {
    problem: "The verification link has expired",
    solution: "Links expire after 24 hours. Request a new verification email.",
  },
  {
    problem: "Older messages are missing on a new device",
    solution: "Restore your keys with your 12-word recovery phrase.",
  },
];

function Docs() {
  const signedIn = session.isLoggedIn();

  return (
    <div className="qs-root">
      <Navbar />

      <div className="docs-layout">
        <aside className="docs-sidebar" aria-label="Contents">
          <span className="docs-sidebar__label">CONTENTS</span>
          <nav>
            <ol className="docs-sidebar__list">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`}>{s.title}</a>
                </li>
              ))}
              <li>
                <a href="#troubleshooting">Troubleshooting</a>
              </li>
            </ol>
          </nav>
        </aside>

        <main className="docs">
          <header className="docs-header">
            <span className="docs-tag">DOCUMENTATION</span>
            <h1 className="docs-title">Quvon user guide</h1>
            <p className="docs-lede">
              Create an account, use rooms, and keep your conversations secure.
            </p>
          </header>

          {sections.map((s, i) => (
            <section key={s.id} id={s.id} className="docs-section">
              <header className="docs-section__head">
                <span className="docs-section__num">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h2 className="docs-section__title">{s.title}</h2>
                  <p className="docs-section__summary">{s.summary}</p>
                </div>
              </header>

              <ol className="docs-steps">
                {s.steps.map((step, j) => (
                  <li key={step.title} className="docs-step">
                    <span className="docs-step__index">{String(j + 1).padStart(2, "0")}</span>
                    <div className="docs-step__body">
                      <h3 className="docs-step__title">{step.title}</h3>
                      <p className="docs-step__text">{step.body}</p>
                      {step.points && (
                        <ul className="docs-points">
                          {step.points.map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ol>

              {s.note && (
                <p className="docs-note">
                  <strong>Note:</strong> {s.note}
                </p>
              )}
            </section>
          ))}

          <section id="troubleshooting" className="docs-section">
            <header className="docs-section__head">
              <span className="docs-section__num">03</span>
              <div>
                <h2 className="docs-section__title">Troubleshooting</h2>
                <p className="docs-section__summary">Common issues and how to resolve them.</p>
              </div>
            </header>

            <div className="docs-table-wrap">
              <table className="docs-table">
                <thead>
                  <tr>
                    <th scope="col">Issue</th>
                    <th scope="col">What to do</th>
                  </tr>
                </thead>
                <tbody>
                  {troubleshooting.map((row) => (
                    <tr key={row.problem}>
                      <td>{row.problem}</td>
                      <td>{row.solution}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="docs-cta">
            {signedIn ? (
              <Link to="/dashboard" className="btn btn-primary btn-md">
                Open dashboard →
              </Link>
            ) : (
              <>
                <Link to="/register" className="btn btn-primary btn-md">
                  Create an account →
                </Link>
                <Link to="/login" className="btn btn-secondary btn-md">
                  Sign in
                </Link>
              </>
            )}
          </div>
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Docs;
