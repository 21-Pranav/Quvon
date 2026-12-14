import { filePayload, messagePayload, verifySignature } from "./signatures";

let worker = null;
let nextId = 1;
const pending = new Map();

function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL("../workers/verify.worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (event) => {
      const { id, results } = event.data;
      pending.get(id)?.(results);
      pending.delete(id);
    };
    worker.onerror = () => {
      worker = false;
    };
  } catch {
    worker = false; // no worker support: verify on the main thread
  }
  return worker;
}

/**
 * Verify many signatures. items: [{kind: "msg"|"file", data, signature, signPublicKey}]
 * Resolves to an array of booleans in the same order.
 */
export function verifyMany(items) {
  if (!items.length) return Promise.resolve([]);
  const w = getWorker();
  if (!w) {
    return Promise.resolve(
      items.map((it) =>
        it?.signPublicKey && it?.signature
          ? verifySignature(it.kind === "file" ? filePayload(it.data) : messagePayload(it.data), it.signature, it.signPublicKey)
          : false
      )
    );
  }
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    w.postMessage({ id, items });
  });
}
