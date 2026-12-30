import SectionDivider from "../common/SectionDivider";
import "../../styles/deploy.css";

function DeploySection() {
    return (
        <section className="deploy-section" id="deploy">
            <SectionDivider
                label="ON-PREMISES DEPLOYMENT"
                number="05"
            />

            <div className="deploy-block">
                <div className="deploy-copy">
                    <h2 className="deploy-heading">
                        Deploy Quvon on
                        <span className="accent"> your own network.</span>
                    </h2>

                    <p className="deploy-desc">
                        Built for research laboratories, defence and government units, universities,
                        and enterprises that cannot route their communications through a third party.
                        Messages, files, and the database stay on hardware you control.
                    </p>

                    <ul className="deploy-list">
                        <li>Post-quantum key exchange and encryption, running inside your network.</li>
                        <li>One-command setup with Docker, including the web app, API, and database.</li>
                        <li>Data is stored in a volume on your own servers.</li>
                        <li>Secure access over HTTPS for every device on the network.</li>
                    </ul>

                    <a href="#contact" className="btn btn-primary btn-lg">
                        Contact us about deployment →
                    </a>
                </div>

                <pre className="deploy-code" aria-label="Setup command">
{`$ docker compose up --build
# web, api and database start together`}
                </pre>
            </div>
        </section>
    );
}

export default DeploySection;
