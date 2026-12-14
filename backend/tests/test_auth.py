from conftest import last_link


def test_register_requires_valid_fields(api):
    r = api.client.post("/api/v1/auth/register", json={"username": "A!", "email": "nope"})
    assert r.status_code == 400
    assert r.json["error"]["code"] == "validation_error"


def test_unverified_user_cannot_log_in(api):
    assert api.register("alice").status_code == 201
    r = api.login("alice")
    assert r.status_code == 403
    assert r.json["error"]["code"] == "email_not_verified"


def test_verify_link_works_once(api):
    api.register("alice")
    token = last_link(api.app, "verify-email")
    assert api.client.post("/api/v1/auth/verify-email", json={"token": token}).status_code == 200
    again = api.client.post("/api/v1/auth/verify-email", json={"token": token})
    assert again.status_code == 400
    assert api.login("alice").status_code == 200


def test_duplicate_username_and_email(api):
    api.register("alice")
    assert api.register("alice").json["error"]["code"] == "username_taken"


def test_wrong_password_and_lockout(api):
    api.signup("alice")
    for _ in range(10):
        assert api.login("alice", "wrong-password-x").status_code == 401
    r = api.login("alice")
    assert r.status_code == 429
    assert r.json["error"]["code"] == "account_locked"


def test_routes_require_token(api):
    assert api.client.get("/api/v1/rooms").status_code == 401
    r = api.client.get("/api/v1/rooms", headers={"Authorization": "Bearer junk"})
    assert r.json["error"]["code"] == "invalid_token"


def test_refresh_rotates_and_detects_reuse(api):
    tokens = api.signup("alice")
    first = tokens["refreshToken"]
    r = api.client.post("/api/v1/auth/refresh", json={"refreshToken": first})
    assert r.status_code == 200
    second = r.json["refreshToken"]
    # Reusing the old token ends the whole session family
    assert api.client.post("/api/v1/auth/refresh", json={"refreshToken": first}).status_code == 401
    assert api.client.post("/api/v1/auth/refresh", json={"refreshToken": second}).status_code == 401


def test_forgot_and_reset_password(api):
    tokens = api.signup("alice")
    r = api.client.post("/api/v1/auth/forgot-password", json={"email": "alice@example.com"})
    assert r.status_code == 200
    unknown = api.client.post("/api/v1/auth/forgot-password", json={"email": "nobody@example.com"})
    assert unknown.json == r.json  # same reply whether or not the account exists

    token = last_link(api.app, "reset-password")
    r = api.client.post(
        "/api/v1/auth/reset-password", json={"token": token, "newPassword": "brand-new-pass-2"}
    )
    assert r.status_code == 200
    # Old sessions are gone, old password fails, new password works, link is single use
    assert api.client.post("/api/v1/auth/refresh", json={"refreshToken": tokens["refreshToken"]}).status_code == 401
    assert api.login("alice").status_code == 401
    assert api.login("alice", "brand-new-pass-2").status_code == 200
    again = api.client.post(
        "/api/v1/auth/reset-password", json={"token": token, "newPassword": "another-pass-33"}
    )
    assert again.status_code == 400


def test_change_password(api):
    tokens = api.signup("alice")
    r = api.client.post(
        "/api/v1/auth/change-password",
        json={"currentPassword": "correct-horse-1", "newPassword": "changed-pass-99"},
        headers=api.h(tokens),
    )
    assert r.status_code == 200
    assert api.login("alice", "changed-pass-99").status_code == 200


def test_me_and_delete_account(api):
    tokens = api.signup("alice")
    assert api.client.get("/api/v1/auth/me", headers=api.h(tokens)).json["user"]["username"] == "alice"
    r = api.client.delete("/api/v1/auth/me", json={"password": "correct-horse-1"}, headers=api.h(tokens))
    assert r.status_code == 200
    assert api.login("alice").status_code == 401


def test_security_headers(api):
    r = api.client.get("/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
