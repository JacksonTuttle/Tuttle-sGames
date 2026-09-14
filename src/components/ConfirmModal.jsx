/**
 * actions: [{ label, onClick, className }]
 * The first action renders as the modal's primary button (no top margin);
 * subsequent actions stack below it with spacing.
 */
import { coinText } from '../utils/coinText';
export default function ConfirmModal({ title, message, actions }) {
  return (
    <div className="golf-modal-overlay">
      <div className="golf-modal">
        <h3>{title}</h3>
        <p style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.95rem', margin: '0 0 20px', lineHeight: 1.5 }}>
          {coinText(message)}
        </p>
        {actions.map((a, i) => (
          <button
            key={coinText(a.label)}
            className={a.className ?? 'golf-btn'}
            style={{ width: '100%', marginTop: i === 0 ? 0 : 10 }}
            onClick={a.onClick}
          >
            {coinText(a.label)}
          </button>
        ))}
      </div>
    </div>
  );
}
