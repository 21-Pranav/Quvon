import { Link } from "react-router-dom";
import SectionDivider from "../common/SectionDivider";
import "../../styles/deploy.css";

function DeploySection() {
    return (
        <section className="deploy-section" id="deploy">
            <SectionDivider
                label="SELF-HOSTED DEPLOYMENT"
                number="05"
            />

            <div className="deploy-block">
                <div className="deploy-copy">
                    <h2 className="deploy-heading">
                        Run Quvon on
                        <span className="accent"> your own network.</span>
                    </h2>

                    <p className="deploy-desc">
                        Deploy Quvon on your own computer or local network. Your messages and
                        database stay on infrastructure you control.
                    </p>

                    <ul className="deploy-list">
                        <li>One command starts the web app, the API, and MongoDB together.</li>
                        <li>Data is kept in a Docker volume on your own hardware.</li>
                        <li>Network access requires HTTPS, and the guide covers the setup.</li>
                    </ul>

                    <Link to="/docs#docker" className="btn btn-primary btn-lg">
                        Read the deployment guide →
                    </Link>
                </div>

                <pre className="deploy-code" aria-label="Start command">
{`$ docker compose up --build
$ open http://localhost:8080`}
                </pre>
            </div>
        </section>
    );
}

export default DeploySection;
