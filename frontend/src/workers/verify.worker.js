// Verifies ML-DSA-87 signatures off the main thread so long chats don't freeze the page.
import { filePayload, messagePayload, verifySignature } from "../lib/signatures";

self.onmessage = (event) => {
  const { id, items } = event.data;
  const results = items.map((item) => {
    if (!item || !item.signPublicKey || !item.signature) return false;
    const payload = item.kind === "file" ? filePayload(item.data) : messagePayload(item.data);
    return verifySignature(payload, item.signature, item.signPublicKey);
  });
  self.postMessage({ id, results });
};
