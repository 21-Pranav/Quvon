import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import API from "../services/api";
import { session } from "../services/session";
import { disconnectSocket } from "../services/socket";

// Crypto code loads only when a signed-in page needs it, keeping the landing page light
const keyring = () => import("../lib/keyring");
const publicKeys = () => import("../lib/publicKeys");

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const { user } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [ready, setReady] = useState(false);
  const [keyCheck, setKeyCheck] = useState({ username: null, unlocked: false });
  // null while this device's keys are still being checked for the current user
  const keysUnlocked = user ? (keyCheck.username === user.username ? keyCheck.unlocked : null) : false;
  const setKeysUnlocked = useCallback(
    (unlocked) => setKeyCheck({ username: session.getUser()?.username ?? null, unlocked }),
    []
  );

  // On first load, turn a stored refresh token into a fresh access token
  useEffect(() => {
    let active = true;
    (async () => {
      if (session.getRefreshToken()) {
        try {
          await session.refresh();
        } catch {
          /* signed out */
        }
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  // Check whether this device holds the user's private keys
  useEffect(() => {
    let active = true;
    if (!user) return undefined;
    publicKeys().then((m) => m.seedOwnKeys(user));
    keyring()
      .then((m) => m.loadIdentity(user))
      .then((identity) => active && setKeyCheck({ username: user.username, unlocked: Boolean(identity) }));
    return () => {
      active = false;
    };
  }, [user]);

  const login = useCallback(async (email, password) => {
    const { data } = await API.post("/auth/login", { email, password });
    session.set(data);
    const identity = await (await keyring()).loadIdentity(data.user);
    setKeyCheck({ username: data.user.username, unlocked: Boolean(identity) });
    return { user: data.user, keysUnlocked: Boolean(identity) };
  }, []);

  const logout = useCallback(async ({ forgetThisDevice = false } = {}) => {
    const username = session.getUser()?.username;
    try {
      await API.post("/auth/logout", { refreshToken: session.getRefreshToken() });
    } catch {
      /* already signed out on the server */
    }
    disconnectSocket();
    const kr = await keyring();
    if (forgetThisDevice) await kr.forgetDevice();
    else await kr.lockOnLogout(username);
    session.clear();
  }, []);

  const value = useMemo(
    () => ({
      user,
      ready,
      isLoggedIn: Boolean(user) && session.isLoggedIn(),
      keysUnlocked,
      setKeysUnlocked,
      login,
      logout,
    }),
    [user, ready, keysUnlocked, setKeysUnlocked, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
