/**
 * RulesButton — a small "?" button that opens the game's rules in a scrollable
 * overlay, so players can re-read how to play without leaving the game.
 *
 * Self-contained styling (inline) so it drops into any game's header
 * regardless of which game CSS is loaded.
 */
import { useState } from 'react';

const btnStyle = {
  width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
  background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.25)',
  color: 'rgba(255,255,255,0.85)', fontSize: '0.95rem', fontWeight: 700,
  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  lineHeight: 1, padding: 0,
};

const overlayStyle = {
  position: 'fixed', inset: 0, zIndex: 2000,
  background: 'rgba(0,0,0,0.78)', display: 'flex',
  alignItems: 'center', justifyContent: 'center', padding: 16,
};

const modalStyle = {
  background: '#131c2b', border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 16, width: '100%', maxWidth: 440, maxHeight: '82vh',
  display: 'flex', flexDirection: 'column', overflow: 'hidden',
};

const headerStyle = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  padding: '14px 18px', borderBottom: '1px solid rgba(255,255,255,0.08)',
};

export default function RulesButton({ title = 'How to Play', children }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button style={btnStyle} onClick={() => setOpen(true)} title="How to play" aria-label="How to play">?</button>
      {open && (
        <div style={overlayStyle} onClick={() => setOpen(false)}>
          <div style={modalStyle} onClick={e => e.stopPropagation()}>
            <div style={headerStyle}>
              <span style={{ fontWeight: 700, fontSize: '1.05rem', color: '#fff' }}>{title}</span>
              <button
                style={{ ...btnStyle, fontSize: '1.05rem' }}
                onClick={() => setOpen(false)}
                aria-label="Close rules"
              >
                ×
              </button>
            </div>
            <div style={{ overflowY: 'auto', padding: '4px 18px 18px', textAlign: 'left' }}>
              {children}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
