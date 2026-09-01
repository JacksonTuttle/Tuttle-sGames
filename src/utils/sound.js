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

import { getSoundEnabled } from './preferences';

let sharedCtx = null;

function getAudioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  return sharedCtx;
}

async function ensureCtx() {
  // Single gate for every sound in the app — the Settings "Sound" toggle.
  if (!getSoundEnabled()) return null;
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

// ── DAILY GOLF SOUNDS ─────────────────────────────────────────────────────────

/** Solid thwack — ball is struck by the club. */
export async function playGolfHitSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Low-frequency thump (body of impact)
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(180, now);
    thump.frequency.exponentialRampToValueAtTime(60, now + 0.08);
    thump.connect(tGain).connect(ctx.destination);
    tGain.gain.setValueAtTime(0.55, now);
    tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    thump.start(now); thump.stop(now + 0.12);
    // High-frequency crack (sharp contact)
    const crack = ctx.createOscillator();
    const cGain = ctx.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(2200, now);
    crack.frequency.exponentialRampToValueAtTime(400, now + 0.04);
    crack.connect(cGain).connect(ctx.destination);
    cGain.gain.setValueAtTime(0.18, now);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    crack.start(now); crack.stop(now + 0.05);
  } catch { /* skip */ }
}

/** Hollow thud + brief rattle — ball hits a wall or the flag pin. */
export async function playGolfWallSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.start(now); osc.stop(now + 0.09);
  } catch { /* skip */ }
}

/** Bubbly splash — ball lands in water / OB penalty. */
export async function playGolfSplashSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // White-noise burst (splash body)
    const bufSize = ctx.sampleRate * 0.35;
    const buf     = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data    = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1);
    const src  = ctx.createBufferSource();
    src.buffer = buf;
    const bpf  = ctx.createBiquadFilter();
    bpf.type      = 'bandpass';
    bpf.frequency.setValueAtTime(800, now);
    bpf.frequency.exponentialRampToValueAtTime(200, now + 0.3);
    bpf.Q.value   = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    src.connect(bpf).connect(gain).connect(ctx.destination);
    src.start(now); src.stop(now + 0.35);
    // Descending plop tone
    const osc  = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.18);
    osc.connect(oGain).connect(ctx.destination);
    oGain.gain.setValueAtTime(0.22, now);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.start(now); osc.stop(now + 0.22);
  } catch { /* skip */ }
}

/** Triumphant jingle — ball sinks into the cup. */
export async function playGolfCupSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now   = ctx.currentTime;
    // Metallic clink
    const clink = ctx.createOscillator();
    const cGain = ctx.createGain();
    clink.type = 'sine';
    clink.frequency.setValueAtTime(1800, now);
    clink.frequency.exponentialRampToValueAtTime(900, now + 0.05);
    clink.connect(cGain).connect(ctx.destination);
    cGain.gain.setValueAtTime(0.3, now);
    cGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    clink.start(now); clink.stop(now + 0.15);
    // Celebratory three-note riff  C5 E5 G5
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + 0.08 + i * 0.14;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
      osc.start(t); osc.stop(t + 0.4);
    });
  } catch { /* skip */ }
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


/** Bright two-note "cha-ching" — winning a blackjack hand (or hitting 21). */
export async function playBJWinSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * 0.11;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  } catch { /* audio unavailable — silently skip */ }
}

/** Low descending "womp" — busting or losing a blackjack hand. */
export async function playBJLoseSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(82, now + 0.5);
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.start(now);
    osc.stop(now + 0.55);
  } catch { /* audio unavailable — silently skip */ }
}

/** Short low beep — one of the five red start lights coming on. */
export async function playRaceBeep() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = 440;
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.09, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch { /* audio unavailable — silently skip */ }
}

/**
 * Dry clock tick — one per second over a timed game's final countdown.
 * `urgent` sharpens and raises it for the last few seconds so the tension
 * builds instead of staying flat (Word Hunt uses it for the last 10s).
 */
export async function playCountdownTick(urgent = false) {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    // A short pitch drop reads as a mechanical "tock" rather than a beep.
    osc.frequency.setValueAtTime(urgent ? 1500 : 1050, now);
    osc.frequency.exponentialRampToValueAtTime(urgent ? 780 : 560, now + 0.04);
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(urgent ? 0.1 : 0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.start();
    osc.stop(now + 0.07);
  } catch { /* audio unavailable — silently skip */ }
}

/** Higher sustained tone — lights out, GO! */
export async function playRaceGo() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = 880;
    osc.connect(gain).connect(ctx.destination);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.55);
    osc.start();
    osc.stop(ctx.currentTime + 0.55);
  } catch { /* audio unavailable — silently skip */ }
}

/** Big low boom + rumble — a high-speed wall slam that blows the car up. */
export async function playRaceCrashSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Rumble body: low-passed noise burst
    const bufSize = ctx.sampleRate * 0.5;
    const buf  = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(1200, now);
    lpf.frequency.exponentialRampToValueAtTime(120, now + 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    src.connect(lpf).connect(gain).connect(ctx.destination);
    src.start(now); src.stop(now + 0.5);

    // Sub-bass thump underneath
    const osc  = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(35, now + 0.25);
    osc.connect(oGain).connect(ctx.destination);
    oGain.gain.setValueAtTime(0.5, now);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.start(now); osc.stop(now + 0.3);
  } catch { /* audio unavailable — silently skip */ }
}

/**
 * ── THE ENGINE ──────────────────────────────────────────────────────────────
 *
 * A continuous note whose pitch follows the car's speed, started when the
 * lights go out and stopped at the flag.
 *
 * Reported as "the background at times is boring… the attention span is hard to
 * keep going", and this is the half of that which is not visual: a ninety-second
 * race was SILENT except for three beeps at the start, a thump on the wall and a
 * chime at the end. Nothing told you how fast you were going, nothing changed
 * when you lifted, and silence is what a screen feels like when nothing is
 * happening.
 *
 * ── WHY IT IS ONE OSCILLATOR PAIR AND NOT A SAMPLE ──────────────────────────
 *
 * This app ships no audio files at all — every sound in it is oscillators and
 * gain envelopes, which is why it has no asset budget for sound and no loading
 * to do. An engine is the one case where that is an advantage rather than a
 * constraint: a looped sample has to be pitch-shifted to follow speed and
 * betrays its loop point, while an oscillator simply IS the pitch you ask for.
 *
 * A sawtooth alone reads as a kazoo. The second, detuned an octave down and
 * mixed low, is what makes it read as an engine rather than a tone — the beat
 * between the two is the roughness the ear hears as combustion.
 *
 * ── AND WHY THE GAIN NEVER JUMPS ────────────────────────────────────────────
 *
 * Every value is set with setTargetAtTime rather than assigned. A frame-by-frame
 * assignment to `frequency.value` at 60fps is sixty discontinuities a second,
 * which is heard as a rasp on top of the note — the exact artefact that makes
 * browser-generated engines sound broken. The short time constant smooths them
 * into one continuous sweep without adding audible lag.
 */
let engine = null;

/** Start the engine loop. Safe to call twice; the second call is a no-op. */
export async function startEngineSound() {
  if (engine) return;
  const ctx = await ensureCtx();
  if (!ctx) return;
  // ensureCtx is async, so two callers in the same tick can both get here.
  if (engine) return;

  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);

  const low = ctx.createOscillator();
  low.type = 'sawtooth';
  low.frequency.value = 60;
  const lowGain = ctx.createGain();
  lowGain.gain.value = 0.5;
  low.connect(lowGain).connect(gain);

  const hi = ctx.createOscillator();
  hi.type = 'square';
  hi.frequency.value = 120;
  const hiGain = ctx.createGain();
  // Quiet. The square is the edge on the note, not the note.
  hiGain.gain.value = 0.12;
  hi.connect(hiGain).connect(gain);

  low.start();
  hi.start();
  // `allowed` mirrors the Settings toggle and is refreshed on a timer by
  // setEngineSpeed; ensureCtx has just confirmed it, so it starts true.
  engine = { ctx, gain, low, hi, allowed: true, nextMuteCheck: 0 };
}

/**
 * Follow the car. `frac` is speed as a fraction of top speed (0..1).
 *
 * Called every frame, so it does no allocation and no lookups beyond the
 * stored nodes — a per-frame function in this app has to be free.
 */
export function setEngineSpeed(frac) {
  if (!engine) return;
  const f = Math.max(0, Math.min(1, frac || 0));
  const t = engine.ctx.currentTime;
  /**
   * THE SOUND TOGGLE HAS TO REACH A NOTE THAT IS ALREADY PLAYING.
   *
   * Every other sound in this app is a one-shot, so `ensureCtx`'s check at the
   * start of it is the whole story: turn Sound off and the next beep simply
   * never starts. An engine is the first continuous one, and it is started once
   * at the lights — so with only that check, a player who opens Settings and
   * turns Sound off mid-race would keep hearing it for the rest of the lap with
   * no way to stop it short of leaving the game.
   *
   * Rechecking is deliberately NOT free-running: this is called every frame,
   * and `getSoundEnabled` reads localStorage synchronously, which is not a
   * thing to do sixty times a second on an old phone. A quarter second is far
   * below what anyone reads as a delay and is 240x less storage traffic.
   */
  if (t >= engine.nextMuteCheck) {
    engine.nextMuteCheck = t + 0.25;
    engine.allowed = getSoundEnabled();
  }
  if (!engine.allowed) {
    engine.gain.gain.setTargetAtTime(0, t, 0.05);
    return;
  }
  // Idle at 55Hz, redline near 210Hz. Not linear: the top half of the range is
  // where a driver spends most of a lap, so it gets most of the pitch.
  engine.low.frequency.setTargetAtTime(55 + 155 * f * f, t, 0.05);
  engine.hi.frequency.setTargetAtTime(110 + 310 * f * f, t, 0.05);
  // Audible when moving, near silent when stopped, and never loud enough to
  // bury the countdown or the wall thump.
  engine.gain.gain.setTargetAtTime(0.010 + 0.030 * f, t, 0.08);
}

/** Stop and tear down. Called on unmount as well as at the flag, so a player
 *  who leaves mid-race does not carry an engine into the next screen. */
export function stopEngineSound() {
  if (!engine) return;
  const { ctx, gain, low, hi } = engine;
  engine = null;
  try {
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    low.stop(ctx.currentTime + 0.3);
    hi.stop(ctx.currentTime + 0.3);
  } catch { /* already stopped */ }
}
