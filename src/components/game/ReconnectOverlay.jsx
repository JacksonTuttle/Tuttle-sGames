/**
 * ReconnectOverlay.jsx — Full-screen prompt shown when the AI has taken over
 * a player's seat after they were away too long, letting them tap back in.
 *
 * Shown by both multiplayer game screens (Golf and Five Crowns) whenever
 * `amReplacedByAI` is true for the local player.
 */

export default function ReconnectOverlay({ onReconnect }) {
  return (
    <div className="golf-reconnect-overlay">
      <div className="golf-reconnect-box">
        <div className="golf-reconnect-title">AI took your spot</div>
        <p className="golf-reconnect-desc">You were away too long. Tap below to take back control.</p>
        <button className="golf-modal-btn" style={{ marginTop: 0 }} onClick={onReconnect}>Reconnect</button>
      </div>
    </div>
  );
}
