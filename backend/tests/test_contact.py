def test_contact_unavailable_without_recipient(app, client):
    app.config["CONTACT_EMAIL"] = ""
    res = client.post("/api/v1/contact", json={
        "name": "Asha", "email": "asha@example.com", "message": "We would like a demo.",
    })
    assert res.status_code == 503
    assert res.get_json()["error"]["code"] == "contact_unavailable"


def test_contact_sends_to_quvon_inbox(app, client):
    app.config["CONTACT_EMAIL"] = "team@quvon.example"
    res = client.post("/api/v1/contact", json={
        "name": "Asha", "email": "asha@example.com", "message": "We would like a demo.",
    })
    assert res.status_code == 202
    sent = app.extensions["sent_emails"]
    assert sent[-1]["to"] == "team@quvon.example"
    assert "asha@example.com" in sent[-1]["text"]


def test_contact_rejects_bad_email_and_newline_in_name(client):
    res = client.post("/api/v1/contact", json={
        "name": "Asha\r\nBcc: x@example.com", "email": "not-an-email", "message": "Hello there.",
    })
    assert res.status_code == 400
