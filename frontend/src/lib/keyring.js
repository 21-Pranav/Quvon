/**
 * Keys in use for the signed-in user: identity keys and room keys.
 * Kept in memory while the page is open, and encrypted in the vault between visits.
 */
import { deriveIdentity, unwrapRoomKey } from "./crypto";
import { deleteByPrefix, getSecret, putSecret, wipeVault } from "./keyVault";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { fromBase64, toBase64 } from "./encoding";

const identities = new Map(); // username -> {kemSecretKey, dsaSecretKey}
const roomKeys = new Map(); // `${roomId}:${version}` -> Uint8Array

const idName = (u, kind) => `${u}:id:${kind}`;
const roomName = (u, roomId, v) => `${u}:room:${roomId}:${v}`;

/** Check stored secret keys belong to the account's published public keys. */
function identityMatches(user, kemSecretKey, dsaSecretKey) {
  try {
    // FIPS 203: an ML-KEM-1024 secret key embeds its public key at bytes 1536..3104
    if (toBase64(kemSecretKey.subarray(1536, 1536 + 1568)) !== user.publicKey) return false;
    const probe = new TextEncoder().encode("quvon-key-check");
    return ml_dsa87.verify(ml_dsa87.sign(probe, dsaSecretKey), probe, fromBase64(user.signPublicKey));
  } catch {
    return false;
  }
}

export async function saveIdentity(username, identity) {
  await putSecret(idName(username, "kem"), identity.kemSecretKey);
  await putSecret(idName(username, "dsa"), identity.dsaSecretKey);
  identities.set(username, { kemSecretKey: identity.kemSecretKey, dsaSecretKey: identity.dsaSecretKey });
}

/**
 * Load this device's identity keys and check they match the account's public keys.
 * Returns null when they're missing or don't match (the user must enter the phrase).
 */
export async function loadIdentity(user) {
  if (identities.has(user.username)) return identities.get(user.username);
  const kemSecretKey = await getSecret(idName(user.username, "kem"));
  const dsaSecretKey = await getSecret(idName(user.username, "dsa"));
  if (!kemSecretKey || !dsaSecretKey) return null;
  if (!identityMatches(user, kemSecretKey, dsaSecretKey)) return null;
  const identity = { kemSecretKey, dsaSecretKey };
  identities.set(user.username, identity);
  return identity;
}

/** Rebuild identity keys from the recovery phrase and store them if they match the account. */
export async function restoreIdentity(user, phrase) {
  const identity = await deriveIdentity(phrase);
  if (identity.publicKey !== user.publicKey || identity.signPublicKey !== user.signPublicKey) {
    throw new Error("phrase_mismatch");
  }
  await saveIdentity(user.username, identity);
  return identity;
}

/** Unwrap (or load) the room keys this user holds. Returns {version: key}. */
export async function loadRoomKeys(user, roomId, envelopes) {
  const identity = await loadIdentity(user);
  if (!identity) throw new Error("identity_locked");
  const out = {};
  for (const { version, envelope } of envelopes) {
    const cacheKey = `${roomId}:${version}`;
    let key = roomKeys.get(cacheKey);
    if (!key) key = await getSecret(roomName(user.username, roomId, version));
    if (!key) {
      key = await unwrapRoomKey(envelope, identity.kemSecretKey, roomId, user.username, version);
      await putSecret(roomName(user.username, roomId, version), key);
    }
    roomKeys.set(cacheKey, key);
    out[version] = key;
  }
  return out;
}

export async function rememberRoomKey(user, roomId, version, key) {
  roomKeys.set(`${roomId}:${version}`, key);
  await putSecret(roomName(user.username, roomId, version), key);
}

export async function forgetRoom(user, roomId) {
  for (const k of [...roomKeys.keys()]) if (k.startsWith(`${roomId}:`)) roomKeys.delete(k);
  await deleteByPrefix(`${user.username}:room:${roomId}:`);
}

/** Normal logout: drop room keys, keep identity keys so this device stays usable. */
export async function lockOnLogout(username) {
  identities.clear();
  roomKeys.clear();
  if (username) await deleteByPrefix(`${username}:room:`);
}

/** "Forget this device": remove every key from this browser. */
export async function forgetDevice() {
  identities.clear();
  roomKeys.clear();
  await wipeVault();
}
