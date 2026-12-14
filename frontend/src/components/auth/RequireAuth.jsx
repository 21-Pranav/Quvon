import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";

const RestoreKeysModal = lazy(() => import("./RestoreKeysModal"));

function LoadingScreen() {
  return (
    <div className="chat-state-screen">
      <div className="chat-state-box">
        <span className="chat-state-box__tag">// INITIALIZING</span>
        <h1 className="chat-state-box__title">Loading secure workspace</h1>
      </div>
    </div>
  );
}

/** Signed-in pages. Asks for the recovery phrase when this device lacks the user's keys. */
export default function RequireAuth({ children }) {
  const { ready, isLoggedIn, keysUnlocked, user, setKeysUnlocked, logout } = useAuth();
  const location = useLocation();

  if (!ready || (isLoggedIn && keysUnlocked === null)) return <LoadingScreen />;
  if (!isLoggedIn) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (!keysUnlocked) {
    return (
      <>
        <LoadingScreen />
        <Suspense fallback={null}>
          <RestoreKeysModal user={user} onRestored={() => setKeysUnlocked(true)} onCancel={() => logout()} />
        </Suspense>
      </>
    );
  }
  return children;
}
