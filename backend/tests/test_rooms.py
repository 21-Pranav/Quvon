import io
import uuid
from datetime import datetime, timezone

from conftest import b64, envelope, sha256_hex


def make_room(api, tokens, name="Team"):
    room_id = "QS-" + uuid.uuid4().hex[:10]
    r = api.client.post(
        "/api/v1/rooms", json={"roomId": room_id, "roomName": name, "envelope": envelope()}, headers=api.h(tokens)
    )
    assert r.status_code == 201, r.json
    return r.json["room"]["roomId"]


def add_member(api, owner, member_name, member_tokens, room_id):
    r = api.client.post(f"/api/v1/rooms/{room_id}/join-requests", headers=api.h(member_tokens))
    assert r.status_code == 201
    req_id = r.json["request"]["id"]
    detail = api.client.get(f"/api/v1/rooms/{room_id}", headers=api.h(owner)).json
    versions = {str(v): envelope() for v in range(1, detail["room"]["keyVersion"] + 1)}
    r = api.client.post(
        f"/api/v1/join-requests/{req_id}/approve", json={"envelopes": versions}, headers=api.h(owner)
    )
    assert r.status_code == 200, r.json


def message(room_id, key_version=1):
    return {
        "roomId": room_id,
        "ciphertext": b64(40),
        "iv": b64(12),
        "signature": b64(4627),
        "keyVersion": key_version,
        "clientMsgId": uuid.uuid4().hex,
        "sentAt": datetime.now(timezone.utc).isoformat(),
    }


def test_non_member_is_blocked_everywhere(api):
    alice = api.signup("alice")
    eve = api.signup("eve")
    room = make_room(api, alice)
    h = api.h(eve)
    assert api.client.get(f"/api/v1/rooms/{room}", headers=h).status_code == 403
    assert api.client.get(f"/api/v1/rooms/{room}/messages", headers=h).status_code == 403
    assert api.client.get(f"/api/v1/rooms/{room}/files", headers=h).status_code == 403
    assert api.client.get(f"/api/v1/rooms/{room}/join-requests", headers=h).status_code == 403
    # Preview shows only safe fields
    preview = api.client.get(f"/api/v1/rooms/{room}/preview", headers=h).json
    assert set(preview) == {"roomId", "roomName", "owner", "isMember", "hasPendingRequest"}


def test_only_owner_can_approve(api):
    alice = api.signup("alice")
    bob = api.signup("bob")
    eve = api.signup("eve")
    room = make_room(api, alice)
    req = api.client.post(f"/api/v1/rooms/{room}/join-requests", headers=api.h(bob)).json["request"]["id"]
    r = api.client.post(
        f"/api/v1/join-requests/{req}/approve", json={"envelopes": {"1": envelope()}}, headers=api.h(eve)
    )
    assert r.status_code == 403
    dup = api.client.post(f"/api/v1/rooms/{room}/join-requests", headers=api.h(bob))
    assert dup.json["error"]["code"] == "request_exists"
    assert api.client.get("/api/v1/join-requests/incoming", headers=api.h(alice)).json["requests"][0]["username"] == "bob"


def test_join_flow_and_member_access(api):
    alice = api.signup("alice")
    bob = api.signup("bob")
    room = make_room(api, alice)
    add_member(api, alice, "bob", bob, room)
    detail = api.client.get(f"/api/v1/rooms/{room}", headers=api.h(bob)).json
    assert detail["room"]["members"] == ["alice", "bob"]
    assert [e["version"] for e in detail["envelopes"]] == [1]
    keys = api.client.get("/api/v1/users/keys?u=alice,bob", headers=api.h(bob)).json["keys"]
    assert set(keys) == {"alice", "bob"}


def test_remove_member_rotates_key(api):
    alice = api.signup("alice")
    bob = api.signup("bob")
    carol = api.signup("carol")
    room = make_room(api, alice)
    add_member(api, alice, "bob", bob, room)
    add_member(api, alice, "carol", carol, room)

    bad = api.client.post(
        f"/api/v1/rooms/{room}/members/bob/remove",
        json={"newVersion": 2, "envelopes": {"alice": envelope()}},
        headers=api.h(alice),
    )
    assert bad.json["error"]["code"] == "envelopes_mismatch"

    r = api.client.post(
        f"/api/v1/rooms/{room}/members/bob/remove",
        json={"newVersion": 2, "envelopes": {"alice": envelope(), "carol": envelope()}},
        headers=api.h(alice),
    )
    assert r.status_code == 200, r.json
    assert api.client.get(f"/api/v1/rooms/{room}", headers=api.h(bob)).status_code == 403
    carol_detail = api.client.get(f"/api/v1/rooms/{room}", headers=api.h(carol)).json
    assert [e["version"] for e in carol_detail["envelopes"]] == [1, 2]


def test_socket_messages_and_pagination(api):
    alice = api.signup("alice")
    eve = api.signup("eve")
    room = make_room(api, alice)

    from quvon.extensions import socketio
    no_token = socketio.test_client(api.app, auth={})
    assert not no_token.is_connected()

    sock = api.socket(alice)
    assert sock.emit("join_room", {"roomId": room}, callback=True) == {"ok": True}
    for _ in range(3):
        ack = sock.emit("send_message", message(room), callback=True)
        assert ack["ok"], ack
    assert sock.emit("send_message", message(room, key_version=2), callback=True)["error"]["code"] == "stale_key"

    same = message(room)
    first = sock.emit("send_message", same, callback=True)
    second = sock.emit("send_message", same, callback=True)
    assert second["duplicate"] and second["message"]["id"] == first["message"]["id"]

    evil = api.socket(eve)
    assert evil.emit("join_room", {"roomId": room}, callback=True)["error"]["code"] == "not_member"
    assert evil.emit("send_message", message(room), callback=True)["error"]["code"] == "not_member"

    page = api.client.get(f"/api/v1/rooms/{room}/messages?limit=2", headers=api.h(alice)).json
    assert len(page["messages"]) == 2 and page["nextCursor"]
    older = api.client.get(
        f"/api/v1/rooms/{room}/messages?limit=2&before={page['nextCursor']}", headers=api.h(alice)
    ).json
    assert len(older["messages"]) == 2 and older["nextCursor"] is None


def test_file_upload_hash_and_access(api):
    alice = api.signup("alice")
    eve = api.signup("eve")
    room = make_room(api, alice)
    data = b"encrypted-bytes" * 100
    form = {
        "encryptedFilename": b64(20),
        "fileNameIV": b64(12),
        "iv": b64(12),
        "signature": b64(4627),
        "contentHash": sha256_hex(data),
        "keyVersion": "1",
    }
    bad = dict(form, contentHash="0" * 64, file=(io.BytesIO(data), "x.bin"))
    r = api.client.post(f"/api/v1/rooms/{room}/files", data=bad, headers=api.h(alice))
    assert r.json["error"]["code"] == "hash_mismatch"

    good = dict(form, file=(io.BytesIO(data), "x.bin"))
    r = api.client.post(f"/api/v1/rooms/{room}/files", data=good, headers=api.h(alice))
    assert r.status_code == 201, r.json
    file_id = r.json["file"]["id"]

    assert api.client.get(f"/api/v1/files/{file_id}/download", headers=api.h(eve)).status_code == 403
    dl = api.client.get(f"/api/v1/files/{file_id}/download", headers=api.h(alice))
    assert dl.status_code == 200 and dl.data == data

    assert api.client.delete(f"/api/v1/files/{file_id}", headers=api.h(alice)).status_code == 200


def test_delete_room(api):
    alice = api.signup("alice")
    room = make_room(api, alice)
    assert api.client.delete(f"/api/v1/rooms/{room}", headers=api.h(alice)).status_code == 200
    assert api.client.get(f"/api/v1/rooms/{room}", headers=api.h(alice)).status_code == 404
