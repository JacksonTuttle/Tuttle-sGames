/**
 * sound.js — Tiny synthesized sound effects via the Web Audio API.
 *
 * No audio asset files are involved — tones are generated with an oscillator.
 * This keeps the bundle small and sidesteps licensing concerns. iOS Safari
 * requires the AudioContext to be created/resumed from a user-gesture handler;
 * the games already require a tap to act, so the lazily-created shared context
 * gets unlocked naturally on first use.
 */

let sharedCtx = null;

function getAudioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  return sharedCtx;
}

/** Short rising chime used to signal "it's your turn". */
export function playTurnChime() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880; // A5
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Audio unavailable or blocked — silently skip
  }
}
