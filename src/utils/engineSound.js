/**
 * engineSound.js — the racing engine: gears, tyres, and the note in between.
 *
 * ── WHY IT IS NOT IN sound.js ───────────────────────────────────────────────
 *
 * sound.js is every one-shot in the app and is imported by twenty-three files,
 * the home screen's click tick among them — so it is in the first load, and so
 * was everything in it. The engine only ever runs on three racing screens, and
 * once it grew a gearbox and a set of tyres the perf budget refused the build
 * at 0.1kB over: every phone was downloading a gearbox to paint the menu. Same
 * lesson as the loot-box opener reached through the daily challenges, and the
 * same fix — put it where only the screens that use it can reach it.
 *
 * It borrows ensureCtx from sound.js so there is still exactly one audio
 * context and one Sound-toggle gate in the app.
 */
import { ensureCtx } from './sound';
import { getSoundEnabled } from './preferences';
import { engineStep } from './engineGearbox';
import { squealFor } from './tyreSqueal';
import { rumbleFor } from './offRoad';
import { boostStep, boostLevel } from './slipstream';
import { bumpStrength } from './carBump';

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
 * A sawtooth alone reads as a kazoo. The second one, mixed low, is the edge on
 * the note — and it is DETUNED off the exact octave, which this comment claimed
 * for a long time while the code sat at exactly 2x. Two oscillators an exact
 * octave apart are harmonically locked: there is no beat between them at all,
 * and what the ear gets is a buzz rather than combustion. A couple of percent
 * out is enough, and it is the right couple of percent because the beat rate
 * then climbs with the revs the way a real engine's roughness does.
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

/**
 * How far off the exact octave the second oscillator sits. See the header: at
 * 2.000 the two are locked and the engine is a buzz.
 */
const OCTAVE_DETUNE = 2.02;

/** Idle and redline, in Hz, for the sawtooth. The square follows it. */
export const IDLE_HZ = 55;
const REV_RANGE_HZ = 175;
/** The engine's master gain at a standstill and flat out. Everything else in
 *  the mix is set against ENGINE_MAX_GAIN — see racingMix.test.js. */
export const ENGINE_IDLE_GAIN = 0.010;
export const ENGINE_MAX_GAIN = 0.040;
/** What the two oscillators under the master are mixed at. */
export const ENGINE_SAW_MIX = 0.5;
export const ENGINE_SQUARE_MIX = 0.12;

/** How long the volume lifts off for on an upshift, in seconds. Long enough to
 *  hear as a gearchange, short enough not to read as a stumble. */
const SHIFT_LIFT_S = 0.09;

/**
 * The tyres. A sawtooth through a narrow bandpass reads as a screech; the
 * bandpass is what stops it reading as a second engine an octave up. Pitch
 * sits where real squeal does, and moves only a little — see tyreSqueal.js.
 */
export const SQUEAL_LOW_HZ = 1100;
const SQUEAL_RANGE_HZ = 500;
/** Loud enough to hear over the engine at full lock, never louder than the
 *  wall thump it must not bury. */
export const SQUEAL_GAIN = 0.028;

/**
 * The grass. Noise, not an oscillator — an engine is a pitch and a squeal is a
 * pitch, but gravel under a tyre is the one sound here with no note in it, and
 * a low sawtooth stood in for it reads as a second engine idling. A second of
 * white noise on a loop, through a lowpass that leaves only the thud, is the
 * same recipe the splash and the wall thump already use for their bodies.
 */
export const RUMBLE_CUTOFF_HZ = 160;
/**
 * 0.05 -> 0.10, AND THE REASON IS THE FILTER. White noise through a 160Hz
 * lowpass keeps about 160/24000 of the noise's power — under one percent — so
 * what comes out has an RMS around eight percent of the gain and peaks around
 * a quarter of it. At 0.05 the grass sat at half the engine's level and would
 * have been lost under it. At 0.10 its peaks land level with the engine, which
 * is what a car on the grass sounds like from the driver's seat. See
 * racingMix.test.js, which does this arithmetic for every layer — and which
 * caught the first retune at 0.35, three times the engine.
 */
export const RUMBLE_GAIN = 0.10;

/**
 * The tow. A turbo is a whine that spools UP and then sits — so a sine that
 * sweeps from low to high over a third of a second when the tow engages, and
 * holds there for as long as it lasts. A sine rather than a sawtooth because
 * the engine and the tyres already own the rough end of the spectrum, and a
 * third rough note in the mix is mud; this one has to sit cleanly above them.
 */
export const BOOST_LOW_HZ = 620;
export const BOOST_HIGH_HZ = 1480;
const BOOST_SPOOL_S = 0.35;
/**
 * 0.022 -> 0.007, AND THE REASON IS THE EAR. A pure sine at 1.4kHz is heard
 * around ten decibels — roughly three times — louder than a 200Hz sawtooth
 * of the same amplitude, because the ear's sensitivity peaks up there. So at
 * 0.022 the tow sat well OVER the engine it was meant to sit under, and a
 * boost that drowns the note it is boosting tells the player less, not more.
 * At 0.007 it is heard at about four-fifths of the engine: clearly there,
 * clearly underneath. See racingMix.test.js, which weights every layer the
 * same way and caught the first retune at 0.012 as still over.
 */
export const BOOST_GAIN = 0.007;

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
  low.frequency.value = IDLE_HZ;
  const lowGain = ctx.createGain();
  lowGain.gain.value = ENGINE_SAW_MIX;
  low.connect(lowGain).connect(gain);

  const hi = ctx.createOscillator();
  hi.type = 'square';
  hi.frequency.value = IDLE_HZ * OCTAVE_DETUNE;
  const hiGain = ctx.createGain();
  // Quiet. The square is the edge on the note, not the note.
  hiGain.gain.value = ENGINE_SQUARE_MIX;
  hi.connect(hiGain).connect(gain);

  // THE TYRES, on their own gain and NOT under the engine's. The engine's gain
  // is lifted on a shift and killed by the Sound toggle; the squeal has to
  // answer the toggle too (below) but must not dip with the throttle — tyres
  // do not care what gear you are in.
  const squeal = ctx.createOscillator();
  squeal.type = 'sawtooth';
  squeal.frequency.value = SQUEAL_LOW_HZ;
  const squealFilter = ctx.createBiquadFilter();
  squealFilter.type = 'bandpass';
  squealFilter.frequency.value = SQUEAL_LOW_HZ;
  squealFilter.Q.value = 6;
  const squealGain = ctx.createGain();
  squealGain.gain.value = 0;
  squeal.connect(squealFilter).connect(squealGain).connect(ctx.destination);

  // THE GRASS, its own chain to the speakers like the tyres, and for the same
  // reason — it must neither lift with a shift nor scale with the throttle.
  const seconds = 1;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const rumble = ctx.createBufferSource();
  rumble.buffer = buf;
  rumble.loop = true;
  const rumbleFilter = ctx.createBiquadFilter();
  rumbleFilter.type = 'lowpass';
  rumbleFilter.frequency.value = RUMBLE_CUTOFF_HZ;
  const rumbleGain = ctx.createGain();
  rumbleGain.gain.value = 0;
  rumble.connect(rumbleFilter).connect(rumbleGain).connect(ctx.destination);

  // THE TOW, its own chain like the others and for the same reasons.
  const boost = ctx.createOscillator();
  boost.type = 'sine';
  boost.frequency.value = BOOST_LOW_HZ;
  const boostGain = ctx.createGain();
  boostGain.gain.value = 0;
  boost.connect(boostGain).connect(ctx.destination);

  low.start();
  hi.start();
  squeal.start();
  rumble.start();
  boost.start();
  // `allowed` mirrors the Settings toggle and is refreshed on a timer by
  // setEngineSpeed; ensureCtx has just confirmed it, so it starts true.
  // `gear` is the gearbox's memory — see engineGearbox.gearFor, which cannot
  // answer without knowing where it came from. `liftUntil` is the moment the
  // upshift's volume lift ends.
  engine = {
    ctx, gain, low, hi, squeal, squealFilter, squealGain, rumble, rumbleGain,
    boost, boostGain,
    // `boostOn` is the tow's memory — see slipstream.boostStep, which needs
    // last frame's answer to report the engage once.
    allowed: true, nextMuteCheck: 0, gear: 0, liftUntil: 0, boostOn: false,
  };
}

/**
 * Follow the car. `frac` is speed as a fraction of top speed (0..1); `steer`
 * is the wheel, -1..1, and drives the tyres; `offRoad` is how far onto the
 * grass the car is, 0..1, and drives the rumble; `draftBoost` is the physics'
 * slipstream flag and drives the tow. All optional, because the hook's tests
 * and any caller that only knows speed still get an engine — and Daily Racer
 * has no tow to pass.
 *
 * Called every frame, so it does no allocation and no lookups beyond the
 * stored nodes — a per-frame function in this app has to be free.
 */
export function setEngineSpeed(frac, steer = 0, offRoad = 0, draftBoost = 0) {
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
    engine.squealGain.gain.setTargetAtTime(0, t, 0.05);
    engine.rumbleGain.gain.setTargetAtTime(0, t, 0.05);
    engine.boostGain.gain.setTargetAtTime(0, t, 0.05);
    return;
  }
  /**
   * ── PITCH FOLLOWS REVS, NOT ROAD SPEED ────────────────────────────────────
   *
   * This was `55 + 155 * f * f` — the note mapped straight onto how fast the
   * car was going. A car in a race sits near the top of that range for almost
   * the whole lap, so the note sat near the top of its range for almost the
   * whole lap and never moved. "It just sounds like a static noise" is exactly
   * what that is.
   *
   * Revs are road speed divided by the selected gear, so they climb, fall off a
   * cliff at each upshift and climb again — and that sawtooth is the sound of a
   * car accelerating. See engineGearbox.js, where the arithmetic lives and can
   * be tested; the fake AudioContext these run against can say a frequency went
   * down, which is a long way from saying the box shifts in the right places.
   */
  const step = engineStep(f, engine.gear);
  engine.gear = step.gear;
  engine.low.frequency.setTargetAtTime(IDLE_HZ + REV_RANGE_HZ * step.revs, t, 0.05);
  // Held to the same note, an octave up and a shade off it — see OCTAVE_DETUNE.
  engine.hi.frequency.setTargetAtTime(
    (IDLE_HZ + REV_RANGE_HZ * step.revs) * OCTAVE_DETUNE, t, 0.05);

  /**
   * AND THE VOLUME LIFTS FOR A MOMENT ON EACH UPSHIFT.
   *
   * The pitch drop alone is a gear change on paper; what makes one audible in a
   * car is the throttle closing while it happens. Without this the sweep just
   * restarts lower and reads as the engine having been turned down.
   *
   * Timed off the audio clock rather than counted in frames, because this is
   * called from a render loop whose rate is whatever the phone can manage — a
   * frame count would make the lift twice as long on a slow one.
   */
  if (step.shifted) engine.liftUntil = t + SHIFT_LIFT_S;
  // Audible when moving, near silent when stopped, and never loud enough to
  // bury the countdown or the wall thump.
  const level = ENGINE_IDLE_GAIN + (ENGINE_MAX_GAIN - ENGINE_IDLE_GAIN) * f;
  engine.gain.gain.setTargetAtTime(
    t < engine.liftUntil ? level * 0.45 : level, t, 0.03);

  /**
   * ── AND THE TYRES, IN THE CORNERS ─────────────────────────────────────────
   *
   * "Change the sounds when the car moves as well, like during turns."
   *
   * The engine follows speed, and a car goes into a bend at much the same
   * speed it came down the straight — so with the engine alone the ear was
   * told nothing had happened. The squeal follows steering effort times speed,
   * the same product the physics turns the car with, past a threshold that
   * keeps gentle driving silent. tyreSqueal.js owns the numbers.
   *
   * A faster time constant on the way in than the engine uses: a squeal that
   * eased in over a tenth of a second starts after the corner has.
   */
  const tyres = squealFor(steer, f);
  engine.squealGain.gain.setTargetAtTime(SQUEAL_GAIN * tyres.level, t, 0.02);
  const hz = SQUEAL_LOW_HZ + SQUEAL_RANGE_HZ * tyres.pitch;
  engine.squeal.frequency.setTargetAtTime(hz, t, 0.03);
  engine.squealFilter.frequency.setTargetAtTime(hz, t, 0.03);

  /**
   * ── AND THE GRASS ─────────────────────────────────────────────────────────
   *
   * "Add a rumble when the car goes off road too."
   *
   * The margin between the road edge and the wall made the same engine note as
   * the road, so the one place a lap goes wrong quietly had no sound. The
   * physics reports how far across that margin the car is; the loudness rises
   * with that and with speed, and is nothing for a car parked on the grass.
   * utils/offRoad.js owns the numbers.
   */
  engine.rumbleGain.gain.setTargetAtTime(RUMBLE_GAIN * rumbleFor(offRoad, f), t, 0.03);

  /**
   * ── AND THE TOW ───────────────────────────────────────────────────────────
   *
   * "Add a boost sound too."
   *
   * The slipstream — the boost you do something to get; the catch-up boost is
   * a standing handicap and stays silent, see slipstream.js. Two parts: on the
   * frame it engages the pitch is dropped to the bottom and swept up over
   * BOOST_SPOOL_S, which is the spool the ear knows as a turbo; while it holds
   * the note sits at the top. Off, the pitch falls back so the next engage
   * sweeps up again rather than starting where the last one left off.
   *
   * The sweep is scheduled on the audio clock in one call, not driven frame by
   * frame — a per-frame ramp would be as smooth as the phone's frame rate,
   * which on the phones this is played on is not smooth.
   */
  const tow = boostStep(draftBoost, f, engine.boostOn);
  engine.boostOn = tow.on;
  if (tow.engaged) {
    engine.boost.frequency.setValueAtTime(BOOST_LOW_HZ, t);
    engine.boost.frequency.exponentialRampToValueAtTime(BOOST_HIGH_HZ, t + BOOST_SPOOL_S);
  } else if (!tow.on) {
    engine.boost.frequency.setTargetAtTime(BOOST_LOW_HZ, t, 0.1);
  }
  engine.boostGain.gain.setTargetAtTime(BOOST_GAIN * boostLevel(tow.on), t, 0.04);
}

/** Stop and tear down. Called on unmount as well as at the flag, so a player
 *  who leaves mid-race does not carry an engine into the next screen. */
export function stopEngineSound() {
  if (!engine) return;
  const { ctx, gain, low, hi, squeal, squealGain, rumble, rumbleGain, boost, boostGain } = engine;
  engine = null;
  try {
    gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    squealGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    rumbleGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    boostGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    low.stop(ctx.currentTime + 0.3);
    hi.stop(ctx.currentTime + 0.3);
    squeal.stop(ctx.currentTime + 0.3);
    rumble.stop(ctx.currentTime + 0.3);
    boost.stop(ctx.currentTime + 0.3);
  } catch { /* already stopped */ }
}

/**
 * A car hitting another car. ONE-SHOT, scaled by how hard.
 *
 * "Add a crash sound when you hit another car."
 *
 * Not playRaceCrashSound: that is the Daily Racer DNF — half a second of
 * rumble and a sub-bass thump for a car that has just died, and a pass that
 * rubs doors is not that. This is a clunk: a short burst of noise through a
 * bandpass in the body-panel range, with a low knock under it, over in under
 * a fifth of a second. Scaled by bumpStrength, which keeps a floor under it so
 * the rub in a slow corner — the commonest contact in a race — is still heard,
 * and is a proper hit at full speed.
 *
 * Here and not in sound.js for the reason the engine is: only Grand Prix ever
 * hits another car, and sound.js is on the entry path.
 */
export async function playCarBumpSound(impactFrac = 0.5) {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const k = bumpStrength(impactFrac);

    // The clunk: noise, bandpassed to the body-panel range.
    const len = Math.floor(ctx.sampleRate * 0.18);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bpf = ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.value = 520;
    bpf.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.42 * k, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    src.connect(bpf).connect(gain).connect(ctx.destination);
    src.start(now); src.stop(now + 0.18);

    // The knock under it: a short sine drop, the weight behind the clunk.
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(60, now + 0.12);
    oGain.gain.setValueAtTime(0.3 * k, now);
    oGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(oGain).connect(ctx.destination);
    osc.start(now); osc.stop(now + 0.14);
  } catch { /* sound is a nicety; a race never waits on it */ }
}

/**
 * Crossing the finish line. ONE-SHOT, the checkered flag.
 *
 * "Add a sound when you cross the finish line."
 *
 * All three racing screens played playBJWinSound at the flag — the two-note
 * chime that pays a blackjack hand — because it was the nearest thing to hand
 * when the finish first needed a sound. A race is not a hand. This is a
 * fanfare: four notes climbing a major arpeggio, then the top held with a
 * shimmer on it, a touch over a second. Distinct from the lap cues on purpose
 * (a lap is playRaceGo's single beep, the final lap playGoingOutSound's
 * warning) so the line means one thing on the last crossing and another on
 * every crossing before it.
 *
 * Here with the engine because only the racing screens cross a line and
 * sound.js is on the entry path.
 */
export const FINISH_NOTES_HZ = [523.25, 659.25, 783.99, 1046.5];
export const FINISH_HOLD_S = 0.7;
export async function playFinishLineSound() {
  try {
    const ctx = await ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const step = 0.12;
    FINISH_NOTES_HZ.forEach((hz, i) => {
      const last = i === FINISH_NOTES_HZ.length - 1;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = hz;
      osc.connect(gain).connect(ctx.destination);
      const t = now + i * step;
      const len = last ? FINISH_HOLD_S : step * 1.6;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(last ? 0.26 : 0.2, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
      osc.start(t);
      osc.stop(t + len);
    });
    // The shimmer on the held note: the same top note a fifth up, quieter,
    // detuned a shade so the two beat — what makes a held note sound like a
    // flag and not a test tone.
    const top = FINISH_NOTES_HZ[FINISH_NOTES_HZ.length - 1];
    const t = now + (FINISH_NOTES_HZ.length - 1) * step;
    const shimmer = ctx.createOscillator();
    const sGain = ctx.createGain();
    shimmer.type = 'sine';
    shimmer.frequency.value = top * 1.5 * 1.004;
    shimmer.connect(sGain).connect(ctx.destination);
    sGain.gain.setValueAtTime(0, t);
    sGain.gain.linearRampToValueAtTime(0.08, t + 0.05);
    sGain.gain.exponentialRampToValueAtTime(0.0001, t + FINISH_HOLD_S);
    shimmer.start(t);
    shimmer.stop(t + FINISH_HOLD_S);
  } catch { /* sound is a nicety; a race never waits on it */ }
}
