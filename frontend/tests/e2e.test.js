/* global process */
/**
 * End-to-end test: the real frontend crypto against the real API and Socket.IO server.
 *
 *   python ../backend/tests/e2e_server.py &      (in-memory database)
 *   npm run test:e2e
 */
import axios from "axios";
import { io } from "socket.io-client";
import {
  decryptFileBody,
  decryptFileMeta,
  decryptText,
  deriveIdentity,
  encryptFile,
  encryptMessage,
  filePayload,
  fingerprint,
  generateRecoveryPhrase,
  generateRoomKey,
  messagePayload,
  sha256Hex,
  toBase64,
  unwrapRoomKey,
  verifySignature,
  wrapRoomKey,
} from "../src/lib/crypto";

const BASE = process.env.E2E_API || "http://127.0.0.1:5077";
const api = axios.create({ baseURL: `${BASE}/api/v1`, validateStatus: () => true });
let failures = 0;

function check(cond, label) {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failures++;
}

async function signup(username) {
  const phrase = generateRecoveryPhrase();
  const id = await deriveIdentity(phrase);
  const r = await api.post("/auth/register", {
    username,
    email: `${username}@example.com`,
    password: "correct-horse-1",
    publicKey: id.publicKey,
    signPublicKey: id.signPublicKey,
  });
  if (r.status !== 201) throw new Error(`register ${username}: ${JSON.stringify(r.data)}`);
  const login = await api.post("/auth/login", { email: `${username}@example.com`, password: "correct-horse-1" });
  return { username, phrase, id, tokens: login.data, h: { Authorization: `Bearer ${login.data.accessToken}` } };
}

function connect(user) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ["websocket"], auth: { token: user.tokens.accessToken } });
    s.on("connect", () => resolve(s));
    s.on("connect_error", reject);
  });
}

const nextEvent = (socket, event) => new Promise((resolve) => socket.once(event, resolve));

async function main() {
  const suffix = Math.random().toString(36).slice(2, 7);
  const alice = await signup(`alice_${suffix}`);
  const bob = await signup(`bob_${suffix}`);
  const carol = await signup(`carol_${suffix}`);

  // Identity is reproducible from the phrase, and the KEM secret embeds the public key
  const again = await deriveIdentity(alice.phrase);
  check(again.publicKey === alice.id.publicKey && again.signPublicKey === alice.id.signPublicKey, "phrase rebuilds the same keys");
  check(toBase64(alice.id.kemSecretKey.subarray(1536, 3104)) === alice.id.publicKey, "ML-KEM secret key embeds its public key at 1536..3104");
  check(/^[0-9A-F]{4}( [0-9A-F]{4}){5}$/.test(await fingerprint(alice.id.publicKey, alice.id.signPublicKey)), "fingerprint format");

  // Alice creates a room
  const roomId = `QS-${suffix}E2E`;
  const roomKey = generateRoomKey();
  const env = await wrapRoomKey(roomKey, alice.id.publicKey, roomId, alice.username, 1);
  let r = await api.post("/rooms", { roomId, roomName: "E2E room", envelope: env }, { headers: alice.h });
  check(r.status === 201, "room created");
  const unwrapped = await unwrapRoomKey(env, alice.id.kemSecretKey, roomId, alice.username, 1);
  check(toBase64(unwrapped) === toBase64(roomKey), "owner unwraps own room key");
  let wrongRoom = false;
  try {
    await unwrapRoomKey(env, alice.id.kemSecretKey, "QS-otherRoom", alice.username, 1);
  } catch {
    wrongRoom = true;
  }
  check(wrongRoom, "envelope can't be moved to another room");

  // Bob asks to join; Alice is told live and approves with Bob's real key
  const aliceSock = await connect(alice);
  const bobSock = await connect(bob);
  const created = nextEvent(aliceSock, "join_request_created");
  r = await api.post(`/rooms/${roomId}/join-requests`, {}, { headers: bob.h });
  check(r.status === 201, "join request sent");
  const event = await created;
  check(event.username === bob.username, "owner notified over socket");
  const keys = (await api.get(`/users/keys?u=${bob.username}`, { headers: alice.h })).data.keys;
  const bobEnv = await wrapRoomKey(roomKey, keys[bob.username].publicKey, roomId, bob.username, 1);
  const decided = nextEvent(bobSock, "join_request_decided");
  r = await api.post(`/join-requests/${event.id}/approve`, { envelopes: { 1: bobEnv } }, { headers: alice.h });
  check(r.status === 200, "request approved");
  check((await decided).status === "approved", "requester notified over socket");

  // Bob loads the room and unwraps his key
  const detail = (await api.get(`/rooms/${roomId}`, { headers: bob.h })).data;
  const bobKey = await unwrapRoomKey(detail.envelopes[0].envelope, bob.id.kemSecretKey, roomId, bob.username, 1);
  check(toBase64(bobKey) === toBase64(roomKey), "member unwraps the room key");

  // Messages: Alice sends, Bob receives, decrypts and verifies
  check((await aliceSock.emitWithAck("join_room", { roomId })).ok, "owner joins socket room");
  check((await bobSock.emitWithAck("join_room", { roomId })).ok, "member joins socket room");
  const incoming = nextEvent(bobSock, "receive_message");
  const msg = await encryptMessage({
    text: "hello post-quantum world",
    roomKey,
    roomId,
    sender: alice.username,
    keyVersion: 1,
    dsaSecretKey: alice.id.dsaSecretKey,
  });
  const ack = await aliceSock.emitWithAck("send_message", msg);
  check(ack.ok, "message accepted");
  const got = await incoming;
  check((await decryptText(bobKey, got.iv, got.ciphertext)) === "hello post-quantum world", "member decrypts message");
  check(verifySignature(messagePayload(got), got.signature, alice.id.signPublicKey), "signature verifies");
  check(!verifySignature(messagePayload({ ...got, roomId: "QS-elsewhere" }), got.signature, alice.id.signPublicKey), "signature fails in another room");

  // Files: Bob uploads, Alice downloads, checks hash + signature, decrypts
  const original = new File([new TextEncoder().encode("secret file contents ".repeat(500))], "notes.txt", { type: "text/plain" });
  const { fields, blob } = await encryptFile({
    file: original,
    roomKey: bobKey,
    roomId,
    sender: bob.username,
    keyVersion: 1,
    dsaSecretKey: bob.id.dsaSecretKey,
  });
  const form = new FormData();
  form.append("file", blob, "encrypted.bin");
  for (const k of ["encryptedFilename", "fileNameIV", "iv", "signature", "contentHash", "keyVersion"]) form.append(k, String(fields[k]));
  r = await api.post(`/rooms/${roomId}/files`, form, { headers: bob.h });
  check(r.status === 201, "file uploaded");
  const fileDoc = r.data.file;
  check(verifySignature(filePayload(fileDoc), fileDoc.signature, bob.id.signPublicKey), "file signature covers contents");
  const dl = await api.get(`/files/${fileDoc.id}/download`, { headers: alice.h, responseType: "arraybuffer" });
  const bytes = new Uint8Array(dl.data);
  check((await sha256Hex(bytes)) === fileDoc.contentHash, "downloaded bytes match signed hash");
  const meta = await decryptFileMeta(roomKey, fileDoc);
  const plain = await decryptFileBody(roomKey, fileDoc.iv, bytes, meta.type);
  check(meta.name === "notes.txt" && (await plain.text()) === (await original.text()), "file decrypts to the original");

  // Carol joins, then Alice removes Bob and rotates the key
  r = await api.post(`/rooms/${roomId}/join-requests`, {}, { headers: carol.h });
  const carolKeys = (await api.get(`/users/keys?u=${carol.username}`, { headers: alice.h })).data.keys;
  await api.post(
    `/join-requests/${r.data.request.id}/approve`,
    { envelopes: { 1: await wrapRoomKey(roomKey, carolKeys[carol.username].publicKey, roomId, carol.username, 1) } },
    { headers: alice.h }
  );
  const newKey = generateRoomKey();
  const removed = nextEvent(bobSock, "member_removed");
  r = await api.post(
    `/rooms/${roomId}/members/${bob.username}/remove`,
    {
      newVersion: 2,
      envelopes: {
        [alice.username]: await wrapRoomKey(newKey, alice.id.publicKey, roomId, alice.username, 2),
        [carol.username]: await wrapRoomKey(newKey, carolKeys[carol.username].publicKey, roomId, carol.username, 2),
      },
    },
    { headers: alice.h }
  );
  check(r.status === 200, "member removed with key rotation");
  check((await removed).username === bob.username, "removed member notified");
  check((await api.get(`/rooms/${roomId}`, { headers: bob.h })).status === 403, "removed member loses access");
  const carolDetail = (await api.get(`/rooms/${roomId}`, { headers: carol.h })).data;
  const v2 = carolDetail.envelopes.find((e) => e.version === 2);
  const carolV2 = await unwrapRoomKey(v2.envelope, carol.id.kemSecretKey, roomId, carol.username, 2);
  check(toBase64(carolV2) === toBase64(newKey), "remaining member gets the new key");
  const stale = await aliceSock.emitWithAck("send_message", { ...msg, clientMsgId: "stale-" + suffix + "xxxx" });
  check(stale.error?.code === "stale_key", "old key version rejected after rotation");

  // History is paginated and readable by the remaining member with the old key version
  const history = (await api.get(`/rooms/${roomId}/messages?limit=10`, { headers: carol.h })).data.messages;
  const carolV1 = await unwrapRoomKey(carolDetail.envelopes.find((e) => e.version === 1).envelope, carol.id.kemSecretKey, roomId, carol.username, 1);
  check((await decryptText(carolV1, history[0].iv, history[0].ciphertext)) === "hello post-quantum world", "new member reads history");

  aliceSock.close();
  bobSock.close();
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll end-to-end checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
