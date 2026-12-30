import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import RequireAuth from "./components/auth/RequireAuth";
import ErrorBoundary from "./components/common/ErrorBoundary";
import LandingPage from "./pages/LandingPage";
import Docs from "./pages/Docs";
import { darkTheme } from "./styles/themes/dark";

// Pages that need the crypto libraries load on demand, so the landing page stays small
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const RoomPortal = lazy(() => import("./pages/RoomPortal"));
const ChatRoom = lazy(() => import("./pages/ChatRoom"));
const CheckEmail = lazy(() => import("./pages/AccountPages").then((m) => ({ default: m.CheckEmail })));
const VerifyEmail = lazy(() => import("./pages/AccountPages").then((m) => ({ default: m.VerifyEmail })));
const ForgotPassword = lazy(() => import("./pages/AccountPages").then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import("./pages/AccountPages").then((m) => ({ default: m.ResetPassword })));

Object.entries(darkTheme).forEach(([key, value]) => {
  document.documentElement.style.setProperty(`--${key}`, value);
});

function Loading() {
  return (
    <div className="chat-state-screen">
      <div className="chat-state-box">
        <span className="chat-state-box__tag">// LOADING</span>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="chat-state-screen">
      <div className="chat-state-box">
        <span className="chat-state-box__tag">// 404</span>
        <h1 className="chat-state-box__title">Page not found</h1>
        <Link to="/" className="btn btn-primary btn-md">
          Go home
        </Link>
      </div>
    </div>
  );
}

const secure = (el) => <RequireAuth>{el}</RequireAuth>;

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="bg-grid" />
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/docs" element={<Docs />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/check-email" element={<CheckEmail />} />
              <Route path="/verify-email" element={<VerifyEmail />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/dashboard" element={secure(<Dashboard />)} />
              <Route path="/rooms" element={secure(<RoomPortal />)} />
              <Route path="/chat/:roomId" element={secure(<ChatRoom />)} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
