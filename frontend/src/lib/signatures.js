import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { fromBase64, utf8 } from "./encoding";

export const FORMAT_VERSION = 1;

export function messagePayload(m) {
  return utf8(
    JSON.stringify([
      "quvon-msg",
      FORMAT_VERSION,
      m.roomId,
      m.sender,
      m.keyVersion,
      m.clientMsgId,
      m.sentAt,
      m.iv,
      m.ciphertext,
    ])
  );
}

export function filePayload(f) {
  return utf8(
    JSON.stringify([
      "quvon-file",
      FORMAT_VERSION,
      f.roomId,
      f.sender,
      f.keyVersion,
      f.contentHash,
      f.iv,
      f.encryptedFilename,
      f.fileNameIV,
    ])
  );
}

export function verifySignature(payloadBytes, signatureB64, signPublicKeyB64) {
  try {
    return ml_dsa87.verify(fromBase64(signatureB64), payloadBytes, fromBase64(signPublicKeyB64));
  } catch {
    return false;
  }
}
