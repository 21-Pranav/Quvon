import { Link } from "react-router-dom";
import "../../styles/Login.css";

/** Shared frame for the small account pages (verify, forgot, reset, check email). */
export default function AuthShell({ title, subtitle, children }) {
  return (
    <div className="login-container">
      <Link to="/" className="back-home btn btn-primary btn-md">
        ← Back to Landing
      </Link>
      <div className="login-card">
        <h1 className="login-title">{title}</h1>
        {subtitle && <p className="login-subtitle">{subtitle}</p>}
        <div className="login-form">{children}</div>
      </div>
    </div>
  );
}
