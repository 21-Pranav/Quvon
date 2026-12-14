/**
 * Session store.
 *
 * - The access token (15 minutes) lives only in memory.
 * - The refresh token is kept in localStorage so a reload keeps the user signed in.
 *   It is rotated on every use, and reusing an old one ends the whole session on the
 *   server. If the frontend and API share one domain, move it to an HttpOnly cookie.
 * - The user's public profile is cached for the UI.
 */
import axios from "axios";
import { config } from "../config";

const REFRESH_KEY = "quvon.refreshToken";
const USER_KEY = "quvon.user";

let accessToken = null;
let refreshing = null;
const listeners = new Set();

function readUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

let snapshot = { user: readUser() };

function emit() {
  snapshot = { user: readUser() };
  listeners.forEach((fn) => fn());
}

export const session = {
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getSnapshot() {
    return snapshot;
  },
  getAccessToken() {
    return accessToken;
  },
  getRefreshToken() {
    return localStorage.getItem(REFRESH_KEY);
  },
  getUser() {
    return snapshot.user;
  },
  isLoggedIn() {
    return Boolean(snapshot.user && localStorage.getItem(REFRESH_KEY));
  },
  set({ accessToken: access, refreshToken, user }) {
    accessToken = access;
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    emit();
  },
  clear() {
    accessToken = null;
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
    emit();
  },
  /** Get a new access token. Concurrent callers share one request. */
  refresh() {
    if (refreshing) return refreshing;
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!refreshToken) return Promise.reject(new Error("no_session"));
    refreshing = axios
      .post(`${config.apiBase}/auth/refresh`, { refreshToken })
      .then(({ data }) => {
        session.set(data);
        return data.accessToken;
      })
      .catch((error) => {
        if (error.response?.status === 401) session.clear();
        throw error;
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  },
};
