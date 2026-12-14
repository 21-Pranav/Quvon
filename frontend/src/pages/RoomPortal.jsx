import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import API, { errorMessage } from "../services/api";
import { connectSocket } from "../services/socket";
import { useAuth } from "../context/AuthContext";
import { generateRoomKey, wrapRoomKey } from "../lib/crypto";
import { rememberRoomKey } from "../lib/keyring";
import "../styles/RoomPortal.css";

const ID_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const newId8 = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ID_CHARS[b % ID_CHARS.length]).join("");

function RoomPortal() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [roomId, setRoomId] = useState("");
  const [roomName, setRoomName] = useState("");
  const [loading, setLoading] = useState(false);
  const [waitingApproval, setWaitingApproval] = useState(false);
  const [error, setError] = useState("");

  // Approval arrives over the socket; no polling
  useEffect(() => {
    if (!waitingApproval) return undefined;
    let socket;
    const onDecided = (event) => {
      if (event.roomId !== roomId.trim()) return;
      if (event.status === "approved") navigate(`/chat/${event.roomId}`);
      else {
        setWaitingApproval(false);
        setError("The room owner declined your request.");
      }
    };
    connectSocket().then((s) => {
      socket = s;
      s.on("join_request_decided", onDecided);
    });
    return () => socket?.off("join_request_decided", onDecided);
  }, [waitingApproval, roomId, navigate]);

  const createRoom = async () => {
    if (!roomName.trim()) {
      setError("Please enter a room name.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const roomKey = generateRoomKey();
      // The browser picks the room id so the owner's key envelope is bound to it
      const newId = `QS-${newId8()}`;
      const envelope = await wrapRoomKey(roomKey, user.publicKey, newId, user.username, 1);
      await API.post("/rooms", { roomId: newId, roomName: roomName.trim(), envelope });
      await rememberRoomKey(user, newId, 1, roomKey);
      navigate(`/chat/${newId}`);
    } catch (err) {
      setError(errorMessage(err, "Failed to create secure room"));
    } finally {
      setLoading(false);
    }
  };

  const joinRoom = async () => {
    const id = roomId.trim();
    if (!id) return;
    setError("");
    setLoading(true);
    try {
      const { data: preview } = await API.get(`/rooms/${id}/preview`);
      if (preview.isMember) {
        navigate(`/chat/${id}`);
        return;
      }
      if (!preview.hasPendingRequest) await API.post(`/rooms/${id}/join-requests`);
      setWaitingApproval(true);
    } catch (err) {
      setError(errorMessage(err, "Failed to send join request"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="portal">

      {/* DECORATIVE GRID BACKGROUND */}
      <div className="portal__grid-bg" aria-hidden="true" />

      <div className="portal__inner">

        {/* PAGE LABEL */}
        <div className="portal__header">
          <span className="portal__header-tag">// WORKSPACE PORTAL</span>
          <h1 className="portal__header-title">Select an Action</h1>
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="portal__cards">

          {/* ── CREATE ROOM ── */}
          <div className="portal-card portal-card--create">
            <div className="portal-card__accent" />

            <div className="portal-card__top">
              <span className="portal-card__tag portal-card__tag--primary">// CREATE ROOM</span>
              <h2 className="portal-card__title">Create Secure Workspace</h2>
              <p className="portal-card__desc">
                Generate an encrypted collaboration room with persistent secure communication using ML-KEM post-quantum encryption.
              </p>
            </div>
            <div className="portal-card__input-group">

  <label
    className="portal-card__input-label"
  >
    Room Name
  </label>

  <input
    type="text"
    className="portal-input"
    placeholder="e.g. Quantum Research Group"
    value={roomName}
    onChange={(e) =>
      setRoomName(e.target.value)
    }
    autoComplete="off"
    spellCheck="false"
  />

</div>

            <div className="portal-card__bottom">
              <div className="portal-card__meta">
                <span className="portal-card__meta-item">
                  <span className="portal-card__meta-dot portal-card__meta-dot--primary" />
                  AES-256 Room Key
                </span>
                <span className="portal-card__meta-item">
                  <span className="portal-card__meta-dot portal-card__meta-dot--primary" />
                  ML-KEM Encapsulation
                </span>
              </div>

              <button
                className="portal-btn portal-btn--primary"
                onClick={createRoom}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="portal-btn__spinner" />
                    Initializing Encryption...
                  </>
                ) : (
                  "Create Secure Room →"
                )}
              </button>
            </div>
          </div>

          {/* ── DIVIDER ── */}
          <div className="portal__divider" aria-hidden="true">
            <span className="portal__divider-label">OR</span>
          </div>

          {/* ── JOIN ROOM ── */}
          <div className="portal-card portal-card--join">
            <div className="portal-card__accent portal-card__accent--info" />

            <div className="portal-card__top">
              <span className="portal-card__tag portal-card__tag--info">// JOIN ROOM</span>
              <h2 className="portal-card__title">Join Existing Workspace</h2>
              <p className="portal-card__desc">
                Access a persistent secure room using an encrypted invite code. Your request will be reviewed by the room creator.
              </p>
            </div>

            <div className="portal-card__bottom">
              <div className="portal-card__input-group">
                <label className="portal-card__input-label" htmlFor="roomId">
                  Invite Code
                </label>
                <input
                  id="roomId"
                  type="text"
                  placeholder="e.g. QS-a1B2c3D4"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && joinRoom()}
                  disabled={waitingApproval}
                  className="portal-input"
                  autoComplete="off"
                  spellCheck="false"
                />
              </div>

              <button
                className={`portal-btn ${waitingApproval ? "portal-btn--waiting" : "portal-btn--ghost"}`}
                onClick={joinRoom}
                disabled={loading || waitingApproval}
              >
                {waitingApproval ? (
                  <>
                    <span className="portal-btn__pulse" />
                    Waiting for Approval...
                  </>
                ) : loading ? (
                  <>
                    <span className="portal-btn__spinner portal-btn__spinner--info" />
                    Joining...
                  </>
                ) : (
                  "Send Join Request →"
                )}
              </button>

              {waitingApproval && (
                <div className="portal-card__notice">
                  <span className="portal-card__notice-tag">// ACCESS PENDING</span>
                  <p className="portal-card__notice-text">
                    Join request sent. You'll be taken to the room as soon as the owner approves.
                  </p>
                </div>
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

export default RoomPortal;