import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import API, { errorMessage } from "../services/api";
import { connectSocket } from "../services/socket";
import { useAuth } from "../context/AuthContext";
import RoomCard from "../components/dashboard/RoomCard";
import PendingCard from "../components/dashboard/PendingCard";
import SectionPanel from "../components/dashboard/SectionPanel";
import AccountPanel from "../components/dashboard/AccountPanel";
import "../styles/dashboard.css";

function Dashboard() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [rooms, setRooms] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [roomRes, mineRes, inRes] = await Promise.all([
        API.get("/rooms"),
        API.get("/join-requests/mine"),
        API.get("/join-requests/incoming"),
      ]);
      setRooms(roomRes.data.rooms);
      setPendingRequests(mineRes.data.requests);
      setIncoming(inRes.data.requests);
      setError("");
    } catch (err) {
      setError(errorMessage(err, "Couldn't load your workspace"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // load() only sets state after its requests finish
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // Live updates instead of polling
  useEffect(() => {
    let socket;
    const refresh = () => load();
    connectSocket().then((s) => {
      socket = s;
      s.on("join_request_created", refresh);
      s.on("join_request_decided", refresh);
      s.on("member_removed", refresh);
    });
    return () => {
      socket?.off("join_request_created", refresh);
      socket?.off("join_request_decided", refresh);
      socket?.off("member_removed", refresh);
    };
  }, [load]);

  const createdRooms = rooms.filter((room) => room.owner === user.username);
  const joinedRooms = rooms.filter((room) => room.owner !== user.username);

  const handleLogout = async (forgetThisDevice = false) => {
    await logout({ forgetThisDevice });
    navigate("/", { replace: true });
  };

  // LOADING
  if (loading) {

    return (

      <div className="dashboard-loading">

        <div className="dashboard-loading__inner">

          <span className="dashboard-loading__tag">

            // INITIALIZING

          </span>

          <p className="dashboard-loading__text">

            Loading Secure Workspace

          </p>

          <div className="dashboard-loading__bar">

            <div className="dashboard-loading__fill" />

          </div>

        </div>

      </div>

    );

  }

  return (

    <div className="dashboard">

      {/* HERO BAND */}
      <div className="dashboard__hero">

        <div className="dashboard__hero-inner">

          <div className="dashboard__hero-left">

            <span className="dashboard__tag">

              // QUVON SECURE WORKSPACE

            </span>

            <h1 className="dashboard__heading">

              <span className="dashboard__heading-muted">

                Hello,

              </span>

              <span className="dashboard__heading-name">

                {user?.username}

              </span>

            </h1>

          </div>

          <div className="dashboard__hero-actions">

            <button
              className="btn btn-primary btn-md"
              onClick={() =>
                navigate("/rooms")
              }
            >

              Chatroom Workspace↗
            </button>

            <button
              className="btn btn-secondary btn-md"
              onClick={() =>
                handleLogout(false)
              }
            >

              Logout

            </button>

            <button
              className="btn btn-danger btn-md"
              onClick={() => {

                const confirmed =
                  window.confirm(

`This will permanently remove:

• Private Key
• Recovery Phrase
• Cached Room Keys
• Session Data

from this browser.

Continue?`

                  );

                if (confirmed) {

                  handleLogout(true);

                }

              }}
            >

              Log out & forget device

            </button>

          </div>

        </div>

        {/* STAT STRIP */}
        <div className="stat-strip">

          <div className="stat-strip__item stat-strip__item--primary">

            <span className="stat-strip__value">

              {createdRooms.length}

            </span>

            <span className="stat-strip__label">

              Owned Rooms

            </span>

          </div>

          <div className="stat-strip__divider" />

          <div className="stat-strip__item">

            <span className="stat-strip__value">

              {joinedRooms.length}

            </span>

            <span className="stat-strip__label">

              Joined Rooms

            </span>

          </div>

          <div className="stat-strip__divider" />

          <div className="stat-strip__item stat-strip__item--warning">

            <span className="stat-strip__value">

              {pendingRequests.length}

            </span>

            <span className="stat-strip__label">

              Pending

            </span>

          </div>

        </div>

      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {/* PANELS */}
      <div className="dashboard__body">
        {incoming.length > 0 && (
          <SectionPanel
            label="// INCOMING"
            title="Requests to join your rooms"
            count={incoming.length}
            accent="warning"
            empty=""
          >
            {incoming.map((req) => (
              <PendingCard
                key={req.id}
                request={req}
                incoming
                onOpen={() => navigate(`/chat/${req.roomId}`)}
              />
            ))}
          </SectionPanel>
        )}

        <SectionPanel
          label="// OWNED"
          title="My Secure Rooms"
          count={createdRooms.length}
          accent="primary"
          empty="No secure workspaces created yet."
        >

          {

            createdRooms.map((room) => (

              <RoomCard
                key={room.roomId}
                room={room}
                isOwner={true}
                onOpen={() =>

                  navigate(
                    `/chat/${room.roomId}`
                  )

                }
              />

            ))

          }

        </SectionPanel>

        <SectionPanel
          label="// SHARED"
          title="Joined Secure Rooms"
          count={joinedRooms.length}
          accent="info"
          empty="No joined workspaces yet."
        >

          {

            joinedRooms.map((room) => (

              <RoomCard
                key={room.roomId}
                room={room}
                isOwner={false}
                onOpen={() =>

                  navigate(
                    `/chat/${room.roomId}`
                  )

                }
              />

            ))

          }

        </SectionPanel>

        <SectionPanel
          label="// QUEUE"
          title="Pending Approvals"
          count={pendingRequests.length}
          accent="warning"
          empty="No pending room approvals."
        >

          {

            pendingRequests.map((req) => (

              <PendingCard
                key={req.id}
                request={req}
              />

            ))

          }

        </SectionPanel>

        <AccountPanel onSignedOut={() => navigate("/", { replace: true })} />

      </div>

    </div>

  );

}

export default Dashboard;