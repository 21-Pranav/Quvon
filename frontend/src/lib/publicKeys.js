/**
 * Other users' public keys, fetched in batches and cached.
 *
 * Keys are "pinned" the first time this browser sees them. If the server later
 * returns a different key for the same user, the entry is flagged `changed`, so the
 * UI can warn instead of silently trusting a swapped key.
 */
import API from "../services/api";
import { fingerprint } from "./crypto";

const PINS_KEY = "quvon.pinnedKeys";
const cache = new Map(); // username -> {publicKey, signPublicKey, fingerprint, changed}
const inflight = new Map();

function readPins() {
  try {
    return JSON.parse(localStorage.getItem(PINS_KEY) || "{}");
  } catch {
    return {};
  }
}

function writePin(username, fp) {
  const pins = readPins();
  pins[username] = fp;
  localStorage.setItem(PINS_KEY, JSON.stringify(pins));
}

async function remember(username, keys) {
  const fp = await fingerprint(keys.publicKey, keys.signPublicKey);
  const pinned = readPins()[username];
  const entry = { ...keys, fingerprint: fp, changed: Boolean(pinned && pinned !== fp) };
  if (!pinned) writePin(username, fp);
  cache.set(username, entry);
  return entry;
}

/** Returns {username: entry} for every requested user that exists. */
export async function getPublicKeys(usernames) {
  const wanted = [...new Set(usernames.filter(Boolean))];
  const missing = wanted.filter((u) => !cache.has(u) && !inflight.has(u));
  for (let i = 0; i < missing.length; i += 100) {
    const batch = missing.slice(i, i + 100);
    const request = API.get("/users/keys", { params: { u: batch.join(",") } }).then(async ({ data }) => {
      for (const [name, keys] of Object.entries(data.keys)) await remember(name, keys);
    });
    batch.forEach((u) => inflight.set(u, request));
  }
  await Promise.allSettled(wanted.map((u) => inflight.get(u)));
  wanted.forEach((u) => inflight.delete(u));
  return Object.fromEntries(wanted.filter((u) => cache.has(u)).map((u) => [u, cache.get(u)]));
}

/** Accept a changed key after the user has checked it with the other person. */
export function trustCurrentKey(username) {
  const entry = cache.get(username);
  if (entry) {
    writePin(username, entry.fingerprint);
    entry.changed = false;
  }
}

export function seedOwnKeys(user) {
  if (user) remember(user.username, { publicKey: user.publicKey, signPublicKey: user.signPublicKey });
}
