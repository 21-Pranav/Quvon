import axios from "axios";
import { config } from "../config";
import { session } from "./session";

const API = axios.create({ baseURL: config.apiBase, timeout: 30000 });

const PUBLIC_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/refresh",
  "/auth/verify-email",
  "/auth/resend-verification",
  "/auth/forgot-password",
  "/auth/reset-password",
];

const isPublic = (url = "") => PUBLIC_PATHS.some((p) => url.startsWith(p));

API.interceptors.request.use(async (request) => {
  if (isPublic(request.url)) return request;
  let token = session.getAccessToken();
  if (!token && session.getRefreshToken()) {
    token = await session.refresh();
  }
  if (token) request.headers.Authorization = `Bearer ${token}`;
  return request;
});

API.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const code = error.response?.data?.error?.code;
    if (
      error.response?.status === 401 &&
      ["token_expired", "invalid_token", "unauthorized"].includes(code) &&
      original &&
      !original._retried &&
      !isPublic(original.url)
    ) {
      original._retried = true;
      try {
        const token = await session.refresh();
        original.headers.Authorization = `Bearer ${token}`;
        return API(original);
      } catch {
        session.clear();
      }
    }
    return Promise.reject(error);
  }
);

/** A readable message from an API error. */
export function errorMessage(error, fallback = "Something went wrong. Please try again.") {
  const data = error?.response?.data?.error;
  if (data?.details?.length) {
    return data.details.map((d) => `${d.field}: ${d.message}`).join("\n");
  }
  if (data?.message) return data.message;
  if (error?.code === "ERR_NETWORK") return "Can't reach the server. Check your connection.";
  return fallback;
}

export function errorCode(error) {
  return error?.response?.data?.error?.code;
}

export default API;
