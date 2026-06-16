/**
 * sound.js — Synthesized sound effects via the Web Audio API.
 *
 * No audio asset files — tones are generated with oscillators and gain
 * envelopes.  The AudioContext is created lazily on first use; iOS Safari
 * requires it to be created/resumed inside a user-gesture handler, but the
 * games already need a tap to act so the context gets unlocked naturally.
 *
 * The context can be suspended by the browser (page hidden, idle, etc.).
 * Every exported function awaits ctx.resume() so that sounds reliably play
 * even after a long pause.
 */

let sharedCtx = null;

function getAudioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  return sharedCtx;
}

async function ensureCtx() {
  const ctx = getAudioContext();
  if (!ctx) return null;
  if (ctx.state === 'suspended') await ctx.resume();
  return ctx;
}

/** Crisp short tick — played on every button / link click across the app. */
export async function playClickSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1400, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(600, ctx.currentTime + 0.035);
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.07, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.045);
    osc.start();
    osc.stop(ctx.currentTime + 0.045);
  } catch { /* audio unavailable — silently skip */ }
}

/** Quick descending sweep — played when the human picks up a card. */
export async function playCardDrawSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(700, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.09);
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch { /* audio unavailable — silently skip */ }
}

/** Soft low thud — played when the human places or discards a card. */
export async function playCardPlaceSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(120, ctx.currentTime + 0.07);
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.13, ctx.currentTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.1);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);
  } catch { /* audio unavailable — silently skip */ }
}

/** Soft single note — played when a different player's turn begins. */
export async function playOtherTurnSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 528; // C5 — quieter and lower than the 880 Hz turn chime
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.08, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch { /* audio unavailable — silently skip */ }
}

/** Quick two-note bleep — played when a DM arrives (mimics a text notification). */
export async function playDMSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const notes = [660, 880]; // E5 → A5
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * 0.13;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  } catch { /* audio unavailable — silently skip */ }
}

/** Gentle bell tone — played periodically while waiting in the lobby. */
export async function playLobbyPing() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 440; // A4
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.06, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.5);
    osc.start();
    osc.stop(ctx.currentTime + 1.5);
  } catch { /* audio unavailable — silently skip */ }
}

/** Short rising chime — "it's your turn". */
export async function playTurnChime() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880; // A5
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch { /* audio unavailable — silently skip */ }
}

/** Soft two-note rising chime — played when a new round/hole begins. */
export async function playRoundStartSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const notes = [392, 523.25]; // G4 → C5
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * 0.18;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  } catch { /* audio unavailable — silently skip */ }
}

/** Soft three-note descending figure — played when a round/hole ends. */
export async function playRoundEndSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const notes = [783.99, 659.25, 523.25]; // G5 → E5 → C5
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * 0.16;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.start(t);
      osc.stop(t + 0.45);
    });
  } catch { /* audio unavailable — silently skip */ }
}

/**
 * Triumphant three-note rising figure — played when someone goes out
 * ("Final turn for everyone!").  Intentionally brief so it doesn't
 * compete with the toast animation.
 */
export async function playGoingOutSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99]; // C5 E5 G5
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * 0.13;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.18, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  } catch { /* audio unavailable — silently skip */ }
}

/**
 * Victory fanfare — four ascending notes with a brief pause, played when
 * the player wins the game.
 */
export async function playWinSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    // C5 E5 G5 C6 — major arpeggio landing on the octave
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * 0.16;
      const isLast = i === notes.length - 1;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(isLast ? 0.25 : 0.18, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (isLast ? 0.75 : 0.32));
      osc.start(t);
      osc.stop(t + (isLast ? 0.75 : 0.32));
    });
  } catch { /* audio unavailable — silently skip */ }
}
