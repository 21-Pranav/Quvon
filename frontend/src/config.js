// Set these in .env.development / .env.production (or in your host's dashboard).
// An empty VITE_API_URL means "same address as the website" (used by the Docker setup,
// where nginx forwards /api and /socket.io to the API container).
const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:5000").replace(/\/$/, "");

export const config = {
  apiUrl: API_URL,
  apiBase: `${API_URL}/api/v1`,
  socketUrl: (import.meta.env.VITE_SOCKET_URL || API_URL).replace(/\/$/, "") || undefined,
  maxFileMb: Number(import.meta.env.VITE_MAX_FILE_MB || 25),
};
