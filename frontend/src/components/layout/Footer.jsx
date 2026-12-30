import { Link } from "react-router-dom";
import "../../styles/footer.css"

function Footer() {
    return (
        <footer className="qs-footer">
            <div className="footer-logo">Quvon</div>

            <div className="footer-copy">
                © {new Date().getFullYear()} Quvon. All rights reserved.
            </div>

            <div className="footer-links">
                <Link to="/docs" className="footer-link">
                    Docs
                </Link>

                <a href="#security" className="footer-link">
                    Security
                </a>

                <a href="https://github.com/21-Pranav/Quvon" target="_blank" rel="noopener noreferrer" className="footer-link">
                    GitHub
                </a>
            </div>
        </footer>
    );
}

export default Footer;