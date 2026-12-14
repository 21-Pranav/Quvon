function PendingCard({ request, incoming = false, onOpen }) {
  return (
    <div className="pending-card">
      <span className="pending-card__label">{request.roomName || "ROOM"}</span>
      <h3 className="pending-card__id">{request.roomId}</h3>
      <div className="pending-card__status">
        <span className="pending-card__dot" />
        {incoming ? `${request.username} wants to join` : "Awaiting creator approval"}
      </div>
      {incoming && (
        <button className="room-card__btn room-card__btn--owner" onClick={onOpen}>
          Review in room →
        </button>
      )}
    </div>
  );
}

export default PendingCard;
