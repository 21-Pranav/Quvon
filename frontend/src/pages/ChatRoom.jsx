import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import API, { errorCode, errorMessage } from "../services/api";
import { connectSocket, emitWithAck } from "../services/socket";
import { useAuth } from "../context/AuthContext";
import {
  decryptFileBody,
  decryptFileMeta,
  decryptText,
  encryptFile,
  encryptMessage,
  generateRoomKey,
  sha256Hex,
  wrapRoomKey,
} from "../lib/crypto";
import { forgetRoom, loadIdentity, loadRoomKeys, rememberRoomKey } from "../lib/keyring";
import { getPublicKeys } from "../lib/publicKeys";
import { verifyMany } from "../lib/verifier";
import { config } from "../config";
import "../styles/ChatRoom.css";

const byIdAsc = (a, b) => (a.createdAt || "").localeCompare(b.createdAt || "");

function ChatRoom() {
  const { roomId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const username = user.username;

  const [status, setStatus] = useState("loading"); // loading | ready | not_member | pending | error
  const [copied, setCopied] = useState(false);

  const copyRoomId = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
    } catch {
      // Fallback for browsers that block the clipboard API (e.g. plain HTTP on a local network)
      const field = document.createElement("textarea");
      field.value = roomId;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const [statusText, setStatusText] = useState("");
  const [room, setRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [olderCursor, setOlderCursor] = useState(null);
  const [files, setFiles] = useState([]);
  const [joinRequests, setJoinRequests] = useState([]);
  const [memberKeys, setMemberKeys] = useState({});
  const [message, setMessage] = useState("");
  const [uploadingFile, setUploadingFile] = useState(false);
  const [banner, setBanner] = useState("");
  const [busy, setBusy] = useState(false);

  const keysRef = useRef({}); // version -> room key
  const roomRef = useRef(null);
  const messagesEndRef = useRef(null);
  const isOwner = room?.owner === username;

  // ------------------------------------------------------------ helpers

  /** Decrypt and verify a batch of server messages. Bad ones are marked, not dropped. */
  const openMessages = useCallback(
    async (raw) => {
      const keys = await getPublicKeys(raw.map((m) => m.sender));
      const decrypted = await Promise.allSettled(
        raw.map(async (m) => {
          const key = keysRef.current[m.keyVersion];
          if (!key) throw new Error("no_key");
          return decryptText(key, m.iv, m.ciphertext);
        })
      );
      const verified = await verifyMany(
        raw.map((m) => ({
          kind: "msg",
          data: m,
          signature: m.signature,
          signPublicKey: keys[m.sender]?.signPublicKey,
        }))
      );
      return raw.map((m, i) => ({
        ...m,
        text: decrypted[i].status === "fulfilled" ? decrypted[i].value : null,
        verified: verified[i],
        keyChanged: Boolean(keys[m.sender]?.changed),
      }));
    },
    []
  );

  const openFiles = useCallback(async (raw) => {
    const keys = await getPublicKeys(raw.map((f) => f.sender));
    const metas = await Promise.all(
      raw.map((f) => {
        const key = keysRef.current[f.keyVersion];
        return key ? decryptFileMeta(key, f) : null;
      })
    );
    const verified = await verifyMany(
      raw.map((f) => ({ kind: "file", data: f, signature: f.signature, signPublicKey: keys[f.sender]?.signPublicKey }))
    );
    return raw.map((f, i) => ({
      ...f,
      filename: metas[i]?.name || "Couldn't decrypt name",
      type: metas[i]?.type,
      verified: verified[i],
    }));
  }, []);

  const loadRoom = useCallback(async () => {
    const { data } = await API.get(`/rooms/${roomId}`);
    const identity = await loadIdentity(user);
    if (!identity) throw new Error("identity_locked");
    keysRef.current = await loadRoomKeys(user, roomId, data.envelopes);
    roomRef.current = data.room;
    setRoom(data.room);
    getPublicKeys(data.room.members).then(setMemberKeys);
    return data.room;
  }, [roomId, user]);

  const loadHistory = useCallback(async () => {
    const [msgRes, fileRes] = await Promise.all([
      API.get(`/rooms/${roomId}/messages`, { params: { limit: 50 } }),
      API.get(`/rooms/${roomId}/files`, { params: { limit: 50 } }),
    ]);
    const opened = await openMessages(msgRes.data.messages);
    setMessages(opened.sort(byIdAsc));
    setOlderCursor(msgRes.data.nextCursor);
    setFiles(await openFiles(fileRes.data.files));
  }, [roomId, openMessages, openFiles]);

  const loadRequests = useCallback(async () => {
    const { data } = await API.get(`/rooms/${roomId}/join-requests`);
    const keys = await getPublicKeys(data.requests.map((r) => r.username));
    setJoinRequests(data.requests.map((r) => ({ ...r, keys: keys[r.username] })));
  }, [roomId]);

  // ------------------------------------------------------------ initial load

  useEffect(() => {
    let active = true;
    (async () => {
      setStatus("loading");
      try {
        const loaded = await loadRoom();
        if (!active) return;
        const ack = await emitWithAck("join_room", { roomId });
        if (!ack?.ok) throw new Error(ack?.error?.message || "Couldn't join the live channel");
        await loadHistory();
        if (loaded.owner === username) await loadRequests();
        if (active) setStatus("ready");
      } catch (err) {
        if (!active) return;
        if (errorCode(err) === "not_member") {
          try {
            const { data } = await API.get(`/rooms/${roomId}/preview`);
            setRoom({ roomName: data.roomName, owner: data.owner });
            setStatus(data.hasPendingRequest ? "pending" : "not_member");
          } catch (inner) {
            setStatus("error");
            setStatusText(errorMessage(inner));
          }
        } else {
          setStatus("error");
          setStatusText(errorMessage(err, err.message === "identity_locked" ? "Your keys are locked." : undefined));
        }
      }
    })();
    return () => {
      active = false;
      connectSocket().then((s) => s.emit("leave_room", { roomId }));
    };
  }, [roomId, username, loadRoom, loadHistory, loadRequests]);

  // ------------------------------------------------------------ live events

  useEffect(() => {
    let socket;
    const handlers = {
      receive_message: async (m) => {
        if (m.roomId !== roomId) return;
        const [opened] = await openMessages([m]);
        setMessages((prev) => {
          const rest = prev.filter((p) => p.id !== m.id && p.clientMsgId !== m.clientMsgId);
          return [...rest, opened].sort(byIdAsc);
        });
      },
      message_deleted: (e) => e.roomId === roomId && setMessages((prev) => prev.filter((m) => m.id !== e.id)),
      file_shared: async (f) => {
        if (f.roomId !== roomId) return;
        const [opened] = await openFiles([f]);
        setFiles((prev) => [opened, ...prev.filter((p) => p.id !== f.id)]);
      },
      file_deleted: (e) => e.roomId === roomId && setFiles((prev) => prev.filter((f) => f.id !== e.id)),
      join_request_created: (r) => {
        if (r.roomId === roomId && roomRef.current?.owner === username) loadRequests();
      },
      join_request_decided: (e) => {
        if (e.roomId === roomId && e.status === "approved") window.location.reload();
      },
      member_joined: (e) => e.roomId === roomId && loadRoom(),
      member_left: (e) => e.roomId === roomId && loadRoom(),
      room_key_rotated: async (e) => {
        if (e.roomId !== roomId) return;
        try {
          await loadRoom();
          setBanner(`${e.removed} was removed. The room key was replaced.`);
        } catch {
          /* we may have been the one removed */
        }
      },
      member_removed: async (e) => {
        if (e.roomId !== roomId) return;
        await forgetRoom(user, roomId);
        navigate("/dashboard", { replace: true });
      },
      room_deleted: async (e) => {
        if (e.roomId !== roomId) return;
        await forgetRoom(user, roomId);
        navigate("/dashboard", { replace: true });
      },
    };
    connectSocket().then((s) => {
      socket = s;
      Object.entries(handlers).forEach(([event, fn]) => s.on(event, fn));
      // Rejoin the room after a reconnect
      s.on("connect", rejoin);
    });
    function rejoin() {
      emitWithAck("join_room", { roomId }).catch(() => {});
    }
    return () => {
      if (!socket) return;
      Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
      socket.off("connect", rejoin);
    };
  }, [roomId, username, user, navigate, openMessages, openFiles, loadRoom, loadRequests]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // ------------------------------------------------------------ actions

  const sendMessage = async () => {
    const text = message.trim();
    if (!text || !room) return;
    const identity = await loadIdentity(user);
    const version = roomRef.current.keyVersion;
    const msg = await encryptMessage({
      text,
      roomKey: keysRef.current[version],
      roomId,
      sender: username,
      keyVersion: version,
      dsaSecretKey: identity.dsaSecretKey,
    });
    setMessage("");
    const pending = { ...msg, id: `pending-${msg.clientMsgId}`, text, verified: true, pending: true, createdAt: msg.sentAt };
    setMessages((prev) => [...prev, pending]);
    try {
      const ack = await emitWithAck("send_message", msg);
      if (!ack?.ok) {
        if (ack?.error?.code === "stale_key") await loadRoom();
        throw new Error(ack?.error?.message || "Message not sent");
      }
      setMessages((prev) => {
        if (prev.some((p) => p.id === ack.message.id)) {
          return prev.filter((p) => p.id !== pending.id);
        }
        return prev.map((p) => (p.id === pending.id ? { ...pending, ...ack.message, pending: false } : p));
      });
    } catch (err) {
      setMessages((prev) => prev.map((p) => (p.id === pending.id ? { ...p, pending: false, failed: true } : p)));
      setBanner(err.message || "Message not sent");
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const loadOlder = async () => {
    if (!olderCursor) return;
    const { data } = await API.get(`/rooms/${roomId}/messages`, { params: { before: olderCursor, limit: 50 } });
    const opened = await openMessages(data.messages);
    setMessages((prev) => [...opened, ...prev].sort(byIdAsc));
    setOlderCursor(data.nextCursor);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > config.maxFileMb * 1024 * 1024) {
      setBanner(`Files can be at most ${config.maxFileMb} MB.`);
      return;
    }
    setUploadingFile(true);
    try {
      const identity = await loadIdentity(user);
      const version = roomRef.current.keyVersion;
      const { fields, blob } = await encryptFile({
        file,
        roomKey: keysRef.current[version],
        roomId,
        sender: username,
        keyVersion: version,
        dsaSecretKey: identity.dsaSecretKey,
      });
      const form = new FormData();
      form.append("file", blob, "encrypted.bin");
      ["encryptedFilename", "fileNameIV", "iv", "signature", "contentHash", "keyVersion"].forEach((k) =>
        form.append(k, String(fields[k]))
      );
      await API.post(`/rooms/${roomId}/files`, form);
    } catch (err) {
      setBanner(errorMessage(err, "Upload failed"));
    } finally {
      setUploadingFile(false);
    }
  };

  const downloadFile = async (file) => {
    try {
      if (!file.verified) {
        const ok = window.confirm("This file's signature couldn't be verified. Download anyway?");
        if (!ok) return;
      }
      const { data } = await API.get(`/files/${file.id}/download`, { responseType: "arraybuffer" });
      const bytes = new Uint8Array(data);
      if ((await sha256Hex(bytes)) !== file.contentHash) {
        setBanner("The downloaded file doesn't match its signed hash. It was not opened.");
        return;
      }
      const blob = await decryptFileBody(keysRef.current[file.keyVersion], file.iv, bytes, file.type);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      setBanner(errorMessage(err, "Download failed"));
    }
  };

  const approveRequest = async (req) => {
    if (!req.keys) {
      setBanner("Couldn't load this user's public key.");
      return;
    }
    const warn = req.keys.changed ? "\n\n⚠ This user's key is different from the one this browser saw before." : "";
    const ok = window.confirm(
      `Approve ${req.username}?\n\nCompare this key fingerprint with them (for example by phone):\n${req.keys.fingerprint}${warn}`
    );
    if (!ok) return;
    setBusy(true);
    try {
      const envelopes = {};
      for (const [version, key] of Object.entries(keysRef.current)) {
        envelopes[version] = await wrapRoomKey(key, req.keys.publicKey, roomId, req.username, Number(version));
      }
      await API.post(`/join-requests/${req.id}/approve`, { envelopes });
      setJoinRequests((prev) => prev.filter((r) => r.id !== req.id));
      await loadRoom();
    } catch (err) {
      setBanner(errorMessage(err, "Approval failed"));
    } finally {
      setBusy(false);
    }
  };

  const rejectRequest = async (req) => {
    try {
      await API.post(`/join-requests/${req.id}/reject`);
      setJoinRequests((prev) => prev.filter((r) => r.id !== req.id));
    } catch (err) {
      setBanner(errorMessage(err));
    }
  };

  /** Remove a member and replace the room key so they can't read anything new. */
  const removeMember = async (member) => {
    if (!window.confirm(`Remove ${member} from this room? The room key will be replaced.`)) return;
    setBusy(true);
    try {
      const current = await loadRoom();
      const remaining = current.members.filter((m) => m !== member);
      const keys = await getPublicKeys(remaining);
      const newVersion = current.keyVersion + 1;
      const newKey = generateRoomKey();
      const envelopes = {};
      for (const name of remaining) {
        if (!keys[name]) throw new Error(`Missing public key for ${name}`);
        envelopes[name] = await wrapRoomKey(newKey, keys[name].publicKey, roomId, name, newVersion);
      }
      await API.post(`/rooms/${roomId}/members/${member}/remove`, { newVersion, envelopes });
      await rememberRoomKey(user, roomId, newVersion, newKey);
      await loadRoom();
    } catch (err) {
      setBanner(errorMessage(err, err.message));
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = async () => {
    if (!window.confirm("Leave this room? You'll need the owner's approval to come back.")) return;
    try {
      await API.post(`/rooms/${roomId}/leave`);
      await forgetRoom(user, roomId);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setBanner(errorMessage(err));
    }
  };

  const deleteRoom = async () => {
    if (!window.confirm("Delete this room with all its messages and files? This can't be undone.")) return;
    try {
      await API.delete(`/rooms/${roomId}`);
      await forgetRoom(user, roomId);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setBanner(errorMessage(err));
    }
  };

  const requestToJoin = async () => {
    try {
      await API.post(`/rooms/${roomId}/join-requests`);
      setStatus("pending");
    } catch (err) {
      setStatusText(errorMessage(err));
    }
  };

  // ------------------------------------------------------------ screens

  if (status === "pending" || status === "not_member") {
    return (
      <div className="chat-state-screen">
        <div className="chat-state-box chat-state-box--warning">
          <span className="chat-state-box__tag">// {status === "pending" ? "ACCESS PENDING" : "NO ACCESS"}</span>
          <h1 className="chat-state-box__title">
            {status === "pending" ? "Waiting for Room Approval" : room?.roomName || "Private room"}
          </h1>
          <p className="chat-state-box__desc">
            {status === "pending"
              ? "Your join request was sent to the room owner. This page opens the room as soon as it's approved."
              : `You're not a member of this room. Ask ${room?.owner || "the owner"} to let you in.`}
          </p>
          {statusText && <p className="form-error">{statusText}</p>}
          {status === "not_member" && (
            <button className="btn btn-primary btn-md" onClick={requestToJoin}>
              Request to join
            </button>
          )}
          <button className="btn btn-secondary btn-md" onClick={() => navigate("/dashboard")}>
            Back to dashboard
          </button>
        </div>
      </div>
    );
  }

  if (status === "loading" || status === "error") {
    return (
      <div className="chat-state-screen">
        <div className={`chat-state-box${status === "error" ? " chat-state-box--warning" : ""}`}>
          <span className="chat-state-box__tag">// {status === "error" ? "ERROR" : "INITIALIZING"}</span>
          <h1 className="chat-state-box__title">
            {status === "error" ? "Couldn't open this room" : "Quantum Secure Workspace"}
          </h1>
          {status === "error" && (
            <>
              <p className="chat-state-box__desc">{statusText}</p>
              <button className="btn btn-secondary btn-md" onClick={() => navigate("/dashboard")}>
                Back to dashboard
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="chatroom">
      <div className="chatroom__grid-bg" aria-hidden="true" />

      {/* TOP BAR */}
      <div className="chatroom__topbar">
        <div className="chatroom__topbar-inner">
          <div className="chatroom__topbar-left">
            <span className="chatroom__tag">// Quvon</span>
            <h1 className="chatroom__title">{room.roomName}</h1>
            <p className="chatroom__owner">
              Created by {room.owner} · {room.members.length} members · key v{room.keyVersion}
            </p>
          </div>
          <div className="room-actions">
            <div className="chatroom__room-id-badge">
              <span className="chatroom__room-id-label">ROOM ID</span>
              <span className="chatroom__room-id-value">{roomId}</span>
            </div>
            <button className="btn btn-secondary btn-md" onClick={() => navigate("/dashboard")}>
              Dashboard
            </button>
            {isOwner ? (
              <button className="btn btn-danger btn-md" onClick={deleteRoom}>
                Delete room
              </button>
            ) : (
              <button className="btn btn-danger btn-md" onClick={leaveRoom}>
                Leave
              </button>
            )}
          </div>
        </div>
      </div>

      {banner && (
        <div className="chat-banner" role="status" onClick={() => setBanner("")}>
          {banner} (click to dismiss)
        </div>
      )}

      {/* BODY */}
      <div className="chatroom__body">
        {/* SIDEBAR */}
        <aside className="chatroom__sidebar">
          <div className="sidebar__header">
            <div>
              <span className="sidebar__tag">// ENCRYPTED STORAGE</span>
              <h2 className="sidebar__title">Shared Files</h2>
            </div>
            <label className={`sidebar__upload-btn ${uploadingFile ? "sidebar__upload-btn--busy" : ""}`}>
              {uploadingFile ? "Uploading..." : "Upload ↑"}
              <input type="file" hidden onChange={handleFileUpload} disabled={uploadingFile} />
            </label>
          </div>

          <div className="sidebar__file-list">
            {files.length === 0 ? (
              <div className="sidebar__empty">No encrypted files shared yet.</div>
            ) : (
              files.map((file) => (
                <div key={file.id} className="file-card">
                  <div className="file-card__info">
                    <span className="file-card__name">{file.filename}</span>
                    <span className="file-card__meta">by {file.sender}</span>
                    <span className="file-card__time">{new Date(file.createdAt).toLocaleString()}</span>
                    <div className={`msg__meta${file.verified ? "" : " msg__meta--bad"}`}>
                      {file.verified ? "✓ ML-DSA verified" : "⚠ Signature not valid"}
                    </div>
                  </div>
                  <button className="file-card__btn" onClick={() => downloadFile(file)}>
                    Download ↓
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="sidebar__header">
            <div>
              <span className="sidebar__tag">// MEMBERS</span>
              <h2 className="sidebar__title">Key fingerprints</h2>
            </div>
          </div>
          <ul className="member-list">
            {room.members.map((m) => (
              <li key={m}>
                <span>
                  {m}
                  {m === room.owner ? " (owner)" : ""}
                  <span className={`fingerprint${memberKeys[m]?.changed ? " fingerprint--changed" : ""}`}>
                    {memberKeys[m]?.fingerprint || "…"}
                    {memberKeys[m]?.changed ? " · KEY CHANGED" : ""}
                  </span>
                </span>
                {isOwner && m !== username && (
                  <button className="link-btn" onClick={() => removeMember(m)} disabled={busy}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </aside>

        {/* CHAT MAIN */}
        <div className="chatroom__main">
          {isOwner && joinRequests.length > 0 && (
            <div className="join-requests">
              {joinRequests.map((req) => (
                <div key={req.id} className="join-request-card">
                  <div className="join-request-card__info">
                    <span className="join-request-card__tag">// SECURE JOIN REQUEST</span>
                    <p className="join-request-card__user">
                      <strong>{req.username}</strong> wants to join this workspace.
                    </p>
                    <span className={`fingerprint${req.keys?.changed ? " fingerprint--changed" : ""}`}>
                      Key fingerprint: {req.keys?.fingerprint || "unavailable"}
                    </span>
                  </div>
                  <div className="room-actions">
                    <button className="join-request-card__btn" onClick={() => approveRequest(req)} disabled={busy}>
                      Approve →
                    </button>
                    <button className="link-btn" onClick={() => rejectRequest(req)} disabled={busy}>
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="chat-panel">
            <div className="chat-panel__header">
              <div>
                <span className="chat-panel__tag">// QUANTUM ENCRYPTED CHANNEL</span>
                <h2 className="chat-panel__title">Live Secure Messaging</h2>
              </div>
              <div className="chat-panel__actions">
                <button
                  type="button"
                  className="chat-panel__copy"
                  onClick={copyRoomId}
                  title="Copy room ID"
                >
                  {copied ? "COPIED ✓" : "COPY ROOM ID"}
                </button>
                <div className="chat-panel__status">
                  <span className="chat-panel__status-dot" />
                  SECURE
                </div>
              </div>
            </div>

            <div className="chat-panel__messages">
              {olderCursor && (
                <button className="btn btn-secondary btn-md chat-load-older" onClick={loadOlder}>
                  Load older messages
                </button>
              )}
              {messages.length === 0 && <div className="chat-panel__empty">No secure messages yet.</div>}
              {messages.map((msg) => {
                const isOwn = msg.sender === username;
                let meta = "✓ ML-DSA verified";
                let metaClass = "";
                if (msg.pending) {
                  meta = "Sending…";
                  metaClass = " msg__meta--pending";
                } else if (msg.failed) {
                  meta = "⚠ Not sent";
                  metaClass = " msg__meta--bad";
                } else if (msg.text === null) {
                  meta = "⚠ Couldn't decrypt this message";
                  metaClass = " msg__meta--bad";
                } else if (!msg.verified) {
                  meta = "⚠ Signature not valid";
                  metaClass = " msg__meta--bad";
                } else if (msg.keyChanged) {
                  meta = "⚠ Sender's key changed";
                  metaClass = " msg__meta--bad";
                }
                return (
                  <div key={msg.id} className={`msg ${isOwn ? "msg--own" : "msg--other"}`}>
                    <div className={`msg__bubble ${isOwn ? "msg__bubble--own" : "msg__bubble--other"}`}>
                      <span className="msg__username">{msg.sender}</span>
                      <p className="msg__text">{msg.text ?? "••••••"}</p>
                      <div className={`msg__meta${metaClass}`}>
                        <span>{meta}</span>
                        <span>{new Date(msg.createdAt || msg.sentAt).toLocaleTimeString()}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            <div className="chat-panel__input-bar">
              <input
                type="text"
                className="chat-input"
                placeholder="Enter secure message..."
                value={message}
                maxLength={8000}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={handleKeyDown}
                autoComplete="off"
                spellCheck="false"
              />
              <button className="chat-send-btn" onClick={sendMessage} disabled={!message.trim()}>
                Send →
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ChatRoom;
