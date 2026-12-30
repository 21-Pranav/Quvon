import { Link } from "react-router-dom";
import Navbar from "../components/layout/Navbar";
import Footer from "../components/layout/Footer";
import "../styles/Docs.css";

const sections = [
  {
    id: "getting-started",
    title: "Getting started",
    intro: "Create an account, verify your email address, and sign in.",
    steps: [
      "Open the Quvon site and select Register.",
      "Enter a username, email address, and password.",
      "Write down the 12-word recovery phrase on paper and keep it private. Quvon never stores this phrase. It is the only way to restore your encryption keys on a new device.",
      "Open the verification email and select the link. The link works once and expires after 24 hours.",
      "Sign in with your email address and password.",
    ],
    note: "If you forget your password, select Forgot password on the sign-in page. The reset link expires after 30 minutes.",
  },
  {
    id: "rooms",
    title: "Rooms and the room ID",
    intro: "Each room has a room ID that starts with QS- followed by 6 to 12 letters or numbers.",
    steps: [
      "Create a room from the dashboard.",
      "To invite someone, share the room ID. They send a join request, and the room owner approves or declines it.",
      "To copy the room ID, open the room and select COPY ROOM ID at the top right of the chat panel. The button shows COPIED once the ID is on your clipboard.",
      "To remove a member, use the room owner's controls. Quvon then rotates the room key, so the removed member cannot read new messages.",
    ],
  },
  {
    id: "docker",
    title: "Running Quvon on your own computer",
    intro: "Run the full app (web, API, and database) with Docker Desktop.",
    steps: [
      "Install Docker Desktop and start it.",
      "Open a terminal in the Quvon project folder.",
      "Run docker compose up --build. The first build takes a few minutes.",
      "Open http://localhost:8080 in your browser.",
      "Stop the app with docker compose down. Your data is kept in the mongo-data volume and is available after a restart.",
    ],
    note: "Before using Quvon for anything beyond testing, set your own JWT_SECRET (at least 32 characters). The default development secret is not safe for real use.",
  },
  {
    id: "local-network",
    title: "Deploying on your local network",
    intro: "Quvon can serve users on a private network, such as an office or a home network. Encryption requires HTTPS, because browsers only enable the required features on HTTPS or localhost.",
    steps: [
      "Give the server a fixed local address, for example 192.168.1.20.",
      "Create a certificate for that address and the hostname your users will type, and configure the web server to use it.",
      "Set FRONTEND_URL to the HTTPS address, for example https://quvon.local.",
      "Allow the HTTPS port (usually 443) through the host computer's firewall.",
      "Install the certificate's root authority on each client device, or accept the browser warning once.",
    ],
    note: "The default Docker setup serves plain HTTP on port 8080. Use it for a single computer. HTTPS for other devices on the network needs the steps above.",
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    intro: "The problems users report most often.",
    steps: [
      "The first load after a quiet period is slow. The hosted service sleeps when idle, and the first request can take about 50 seconds.",
      "The page shows an old design. Press Ctrl+Shift+R to reload without the cache.",
      "Registration fails. Open the browser console (F12) to see the error, and check that the site address matches the server's FRONTEND_URL setting.",
      "The verification link has expired. Links expire after 24 hours. Request a new verification email.",
      "Older messages do not appear on a new device. Restore your keys with your 12-word recovery phrase. Without the phrase, the keys cannot be restored.",
    ],
  },
];

function Docs() {
  return (
    <div className="qs-root">
      <Navbar />

      <main className="docs">
        <header className="docs-header">
          <span className="docs-tag">// DOCUMENTATION</span>
          <h1 className="docs-title">Quvon Guide</h1>
          <p className="docs-lede">
            Step-by-step instructions for creating an account, using rooms, running Quvon yourself,
            and deploying it on a local network.
          </p>
        </header>

        <nav className="docs-toc" aria-label="On this page">
          {sections.map((s, i) => (
            <a key={s.id} href={`#${s.id}`} className="docs-toc__link">
              {String(i + 1).padStart(2, "0")} {s.title}
            </a>
          ))}
        </nav>

        {sections.map((s, i) => (
          <section key={s.id} id={s.id} className="docs-section">
            <h2 className="docs-section__title">
              <span className="docs-section__num">{String(i + 1).padStart(2, "0")}</span>
              {s.title}
            </h2>
            <p className="docs-section__intro">{s.intro}</p>
            <ol className="docs-steps">
              {s.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {s.note && <p className="docs-note">{s.note}</p>}
          </section>
        ))}

        <div className="docs-cta">
          <Link to="/register" className="btn btn-primary btn-md">Create an account</Link>
          <Link to="/" className="btn btn-secondary btn-md">Back to home</Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default Docs;
