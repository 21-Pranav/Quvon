/**
 * Quvon client-side cryptography.
 *
 * Identity:  BIP39 recovery phrase -> HKDF -> ML-KEM-1024 + ML-DSA-87 key pairs
 * Rooms:     random 256-bit AES-GCM room key, wrapped per member with ML-KEM-1024 + HKDF
 * Messages:  AES-256-GCM, signed with ML-DSA-87 over a payload that binds room, sender,
 *            key version, message id, time, IV and ciphertext (no replay into other rooms)
 * Files:     AES-256-GCM, signature covers the SHA-256 of the encrypted bytes
 *
 * The server only ever sees public keys, wrapped keys, ciphertext and signatures.
 */
import * as bip39 from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";

import { fromBase64, toBase64, utf8 } from "./encoding";
import { filePayload, messagePayload } from "./signatures";

export * from "./encoding";
export * from "./signatures";

const dec = new TextDecoder();
const subtle = globalThis.crypto.subtle;

export async function sha256Hex(data) {
  const digest = await subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hkdf(ikm, info, length) {
  const key = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: utf8("quvon"), info: utf8(info) },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export function newId() {
  return globalThis.crypto.randomUUID().replace(/-/g, "");
}

// ---------------------------------------------------------------- identity

export function generateRecoveryPhrase() {
  return bip39.generateMnemonic(wordlist, 128); // 12 words
}

export function isValidRecoveryPhrase(phrase) {
  return bip39.validateMnemonic(normalizePhrase(phrase), wordlist);
}

export function normalizePhrase(phrase) {
  return phrase.trim().toLowerCase().split(/\s+/).join(" ");
}

/** Rebuild the same key pairs from the same phrase, on any device. */
export async function deriveIdentity(phrase) {
  const normalized = normalizePhrase(phrase);
  if (!bip39.validateMnemonic(normalized, wordlist)) throw new Error("invalid_phrase");
  const seed = new Uint8Array(await bip39.mnemonicToSeed(normalized));
  const kemSeed = await hkdf(seed, "quvon/v1/ml-kem-1024", 64);
  const dsaSeed = await hkdf(seed, "quvon/v1/ml-dsa-87", 32);
  const kem = ml_kem1024.keygen(kemSeed);
  const dsa = ml_dsa87.keygen(dsaSeed);
  return {
    kemSecretKey: kem.secretKey,
    dsaSecretKey: dsa.secretKey,
    publicKey: toBase64(kem.publicKey),
    signPublicKey: toBase64(dsa.publicKey),
  };
}

/** Short, human-comparable fingerprint of a user's two public keys. */
export async function fingerprint(publicKey, signPublicKey) {
  const hex = await sha256Hex(utf8(`${publicKey}.${signPublicKey}`));
  return hex.slice(0, 24).toUpperCase().match(/.{4}/g).join(" ");
}

// ---------------------------------------------------------------- AES-GCM

async function aesKey(raw, usage) {
  return subtle.importKey("raw", raw, { name: "AES-GCM" }, false, usage);
}

export async function aesEncrypt(rawKey, plaintextBytes, aad) {
  const iv = randomBytes(12);
  const params = { name: "AES-GCM", iv, ...(aad ? { additionalData: aad } : {}) };
  const ct = await subtle.encrypt(params, await aesKey(rawKey, ["encrypt"]), plaintextBytes);
  return { iv, ciphertext: new Uint8Array(ct) };
}

export async function aesDecrypt(rawKey, iv, ciphertextBytes, aad) {
  const params = { name: "AES-GCM", iv, ...(aad ? { additionalData: aad } : {}) };
  const pt = await subtle.decrypt(params, await aesKey(rawKey, ["decrypt"]), ciphertextBytes);
  return new Uint8Array(pt);
}

// ---------------------------------------------------------------- room keys

export const generateRoomKey = () => randomBytes(32);

const wrapInfo = (roomId, username, version) => `quvon/v1/room-key/${roomId}/${username}/${version}`;

/** Wrap a room key for one member using their ML-KEM-1024 public key. */
export async function wrapRoomKey(roomKey, recipientPublicKeyB64, roomId, username, version) {
  const { cipherText, sharedSecret } = ml_kem1024.encapsulate(fromBase64(recipientPublicKeyB64));
  const info = wrapInfo(roomId, username, version);
  const kek = await hkdf(sharedSecret, info, 32);
  const { iv, ciphertext } = await aesEncrypt(kek, roomKey, utf8(info));
  return {
    kemCiphertext: toBase64(cipherText),
    encryptedRoomKey: toBase64(ciphertext),
    iv: toBase64(iv),
  };
}

export async function unwrapRoomKey(envelope, kemSecretKey, roomId, username, version) {
  const sharedSecret = ml_kem1024.decapsulate(fromBase64(envelope.kemCiphertext), kemSecretKey);
  const info = wrapInfo(roomId, username, version);
  const kek = await hkdf(sharedSecret, info, 32);
  return aesDecrypt(kek, fromBase64(envelope.iv), fromBase64(envelope.encryptedRoomKey), utf8(info));
}

// ---------------------------------------------------------------- messages

export async function encryptMessage({ text, roomKey, roomId, sender, keyVersion, dsaSecretKey }) {
  const { iv, ciphertext } = await aesEncrypt(roomKey, utf8(text));
  const msg = {
    roomId,
    sender,
    keyVersion,
    clientMsgId: newId(),
    sentAt: new Date().toISOString(),
    iv: toBase64(iv),
    ciphertext: toBase64(ciphertext),
  };
  msg.signature = toBase64(ml_dsa87.sign(messagePayload(msg), dsaSecretKey));
  return msg;
}

export async function decryptText(roomKey, ivB64, ciphertextB64) {
  return dec.decode(await aesDecrypt(roomKey, fromBase64(ivB64), fromBase64(ciphertextB64)));
}

// ---------------------------------------------------------------- files

export async function encryptFile({ file, roomKey, roomId, sender, keyVersion, dsaSecretKey }) {
  const meta = JSON.stringify({ name: file.name, type: file.type || "application/octet-stream" });
  const nameEnc = await aesEncrypt(roomKey, utf8(meta));
  const body = await aesEncrypt(roomKey, new Uint8Array(await file.arrayBuffer()));
  const fields = {
    roomId,
    sender,
    keyVersion,
    contentHash: await sha256Hex(body.ciphertext),
    iv: toBase64(body.iv),
    encryptedFilename: toBase64(nameEnc.ciphertext),
    fileNameIV: toBase64(nameEnc.iv),
  };
  fields.signature = toBase64(ml_dsa87.sign(filePayload(fields), dsaSecretKey));
  return { fields, blob: new Blob([body.ciphertext]) };
}

export async function decryptFileMeta(roomKey, file) {
  try {
    return JSON.parse(await decryptText(roomKey, file.fileNameIV, file.encryptedFilename));
  } catch {
    return null;
  }
}

export async function decryptFileBody(roomKey, ivB64, encryptedBytes, type) {
  const plain = await aesDecrypt(roomKey, fromBase64(ivB64), encryptedBytes);
  return new Blob([plain], { type: type || "application/octet-stream" });
}

