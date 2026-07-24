/**
 * announcer.js — spoken casino-dealer callouts via the Web Speech API.
 *
 * No audio assets or server-side TTS available in this environment, so this
 * uses the browser's built-in speechSynthesis — quality/voice varies by
 * device and OS (a known limitation, not a bug). Gated by both the app-wide
 * Sound toggle (the voice is a kind of sound) AND its own Announcer toggle,
 * so a player can silence just the voice while keeping other sound effects.
 */
import { getSoundEnabled, getAnnouncerEnabled } from './preferences';

function voiceEnabled() {
  return getSoundEnabled() && getAnnouncerEnabled();
}

/** Speaks one line, cancelling anything still in-flight so lines never
 *  stack/overlap when events fire in quick succession. */
export function announce(text) {
  if (!voiceEnabled()) return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.95;
    u.pitch = 0.85;
    synth.speak(u);
  } catch { /* speech synthesis unavailable — silently skip */ }
}

/** Speaks each line in order, one at a time, without cancelling the ones
 *  before it — for a short back-to-back sequence like "Seven out! Line
 *  away!" followed by "Pay the Don'ts!". */
export function announceSequence(lines) {
  if (!voiceEnabled()) return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  try {
    synth.cancel();
    for (const text of lines) {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 0.95;
      u.pitch = 0.85;
      synth.speak(u);
    }
  } catch { /* speech synthesis unavailable — silently skip */ }
}
