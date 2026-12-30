import { useState } from "react";
import SectionDivider from "../common/SectionDivider";
import API, { errorMessage } from "../../services/api";
import "../../styles/contact.css";

const empty = { name: "", email: "", message: "" };

function ContactSection() {
  const [form, setForm] = useState(empty);
  const [status, setStatus] = useState({ state: "idle", text: "" });

  const update = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setStatus({ state: "sending", text: "" });
    try {
      await API.post("/contact", {
        name: form.name.trim(),
        email: form.email.trim(),
        message: form.message.trim(),
      });
      setForm(empty);
      setStatus({ state: "sent", text: "Thank you. Your message has been sent to the Quvon team." });
    } catch (err) {
      setStatus({ state: "error", text: errorMessage(err, "Your message could not be sent. Please try again.") });
    }
  };

  return (
    <section className="contact-section" id="contact">
      <SectionDivider label="CONTACT" number="06" />

      <div className="contact-block">
        <h2 className="contact-heading">
          Contact <span className="accent">us.</span>
        </h2>

        <p className="contact-desc">
          For deployment on your own network, licensing, or support, send us a message.
          It goes directly to the Quvon team.
        </p>

        <form className="contact-form" onSubmit={submit} noValidate>
          <label className="contact-field">
            <span>Name</span>
            <input value={form.name} onChange={update("name")} maxLength={100} required />
          </label>

          <label className="contact-field">
            <span>Email</span>
            <input type="email" value={form.email} onChange={update("email")} maxLength={254} required />
          </label>

          <label className="contact-field">
            <span>Message</span>
            <textarea
              value={form.message}
              onChange={update("message")}
              rows={5}
              minLength={10}
              maxLength={3000}
              required
            />
          </label>

          <button type="submit" className="btn btn-primary btn-lg" disabled={status.state === "sending"}>
            {status.state === "sending" ? "Sending…" : "Send message →"}
          </button>

          {status.text && (
            <p className={`contact-status contact-status--${status.state}`} role="status">
              {status.text}
            </p>
          )}
        </form>
      </div>
    </section>
  );
}

export default ContactSection;
