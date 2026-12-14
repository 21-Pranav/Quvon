/**
 * Encrypted key storage in IndexedDB.
 *
 * Secrets (private keys, room keys) are encrypted with an AES-GCM key that is
 * created as NON-EXTRACTABLE by WebCrypto and stored in IndexedDB as a CryptoKey
 * object. Page scripts can use it but can never read its raw bytes, so a copy of
 * the database or localStorage alone doesn't reveal any secret. The recovery
 * phrase is never stored.
 */
const DB_NAME = "quvon-vault";
const STORE = "items";
const WRAP_KEY_ID = "__wrap_key__";

let dbPromise = null;
let wrapKeyPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const req = fn(store);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

function getWrapKey() {
  if (wrapKeyPromise) return wrapKeyPromise;
  wrapKeyPromise = (async () => {
    const existing = await tx("readonly", (s) => s.get(WRAP_KEY_ID));
    if (existing) return existing;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    await tx("readwrite", (s) => s.put(key, WRAP_KEY_ID));
    return key;
  })();
  return wrapKeyPromise;
}

export async function putSecret(name, bytes) {
  const key = await getWrapKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes);
  await tx("readwrite", (s) => s.put({ iv, data }, name));
}

export async function getSecret(name) {
  const item = await tx("readonly", (s) => s.get(name));
  if (!item) return null;
  try {
    const key = await getWrapKey();
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: item.iv }, key, item.data));
  } catch {
    return null;
  }
}

export async function deleteByPrefix(prefix) {
  const keys = await tx("readonly", (s) => s.getAllKeys());
  const doomed = keys.filter((k) => typeof k === "string" && k.startsWith(prefix));
  if (doomed.length) {
    await tx("readwrite", (s) => {
      doomed.forEach((k) => s.delete(k));
    });
  }
}

/** Remove every key from this browser, including the wrapping key. */
export async function wipeVault() {
  await tx("readwrite", (s) => s.clear());
  wrapKeyPromise = null;
}
