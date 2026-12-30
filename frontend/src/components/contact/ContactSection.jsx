import SectionDivider from "../common/SectionDivider";
import "../../styles/contact.css";

// Set VITE_CONTACT_EMAIL in the hosting environment to the Quvon mailbox.
const contactEmail = import.meta.env.VITE_CONTACT_EMAIL || "";

function ContactSection() {
    if (!contactEmail) return null;

    const mailto = `mailto:${contactEmail}?subject=${encodeURIComponent("Quvon enquiry")}`;

    return (
        <section className="contact-section" id="contact">
            <SectionDivider
                label="CONTACT"
                number="06"
            />

            <div className="contact-block">
                <h2 className="contact-heading">
                    Contact <span className="accent">us.</span>
                </h2>

                <p className="contact-desc">
                    For deployment on your own network, licensing, or support, write to the Quvon team.
                    Your message is sent straight to our inbox.
                </p>

                <a href={mailto} className="btn btn-primary btn-lg">
                    Email the Quvon team →
                </a>

                <p className="contact-address">{contactEmail}</p>
            </div>
        </section>
    );
}

export default ContactSection;
