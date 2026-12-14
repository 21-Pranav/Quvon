import { io } from "socket.io-client";
import { config } from "../config";
import { session } from "./session";

let socket = null;

/** One authenticated socket per signed-in session, created on first use. */
export function getSocket() {
  if (socket) return socket;
  socket = io(config.socketUrl, {
    transports: ["websocket"],
    autoConnect: false,
    // Called on every (re)connect, so a refreshed token is always used
    auth: (cb) => cb({ token: session.getAccessToken() }),
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    randomizationFactor: 0.5,
  });

  socket.on("connect_error", async (err) => {
    if (["token_expired", "invalid_token", "unauthorized"].includes(err.message)) {
      try {
        await session.refresh();
        socket.connect();
      } catch {
        session.clear();
      }
    }
  });

  socket.on("force_logout", () => {
    session.clear();
    window.location.assign("/login?signedOut=1");
  });

  return socket;
}

export async function connectSocket() {
  const s = getSocket();
  if (s.connected) return s;
  if (!session.getAccessToken()) await session.refresh();
  s.connect();
  return s;
}

export function disconnectSocket() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

/** Emit with an acknowledgement and a timeout. Resolves to the server's ack. */
export async function emitWithAck(event, data, timeoutMs = 10000) {
  const s = await connectSocket();
  return s.timeout(timeoutMs).emitWithAck(event, data);
}
