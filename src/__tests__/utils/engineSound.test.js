/**
 * engineSound.test.js — the engine follows the car, and the Sound toggle can
 * still reach it once it is running.
 *
 * ── WHY THIS ONE IS DIFFERENT FROM EVERY OTHER SOUND IN THE APP ─────────────
 *
 * Racing was silent. "For the racing, I was told the background at times is
 * boring. Like the attention span is hard to keep going" — and half of that is
 * that a ninety-second race made three beeps at the start, a thump on the wall,
 * and a chime at the end. Nothing told you how fast you were going.
 *
 * The engine that fixes it is the FIRST CONTINUOUS sound this app has. Every
 * other one is a one-shot, and for a one-shot the Settings toggle is checked
 * once, in ensureCtx, at the moment it starts: turn Sound off and the next beep
 * simply never happens. An engine is started once at the lights and then runs
 * for the whole race, so that single check happens once and never again — a
 * player who opens Settings mid-race and turns Sound off would have gone on
 * hearing it until the flag, with no way to stop it but leaving the game.
 *
 * That is the hole this file exists for. The pitch assertions are here too, but
 * they are the cheap half.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* A WebAudio stand-in that records what was asked of it. jsdom has no audio at
   all, so without this every function under test takes its `catch` and passes
   for the wrong reason — which is the classic vacuous shape for sound tests. */
function fakeCtx() {
  const made = [];
  const param = (name, owner) => ({
    value: 0,
    _name: name,
    setTargetAtTime: vi.fn(function (v) { owner.log.push([name, v]); this.value = v; }),
  });
  const mk = (kind) => {
    const node = { kind, log: [], connect: vi.fn(() => node), start: vi.fn(), stop: vi.fn() };
    if (kind === 'gain') node.gain = param('gain', node);
    else node.frequency = param('frequency', node);
    made.push(node);
    return node;
  };
  return {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {}),
    createGain: () => mk('gain'),
    createOscillator: () => mk('osc'),
    _made: made,
  };
}

let ctx;
let sound;
let enabled;

beforeEach(async () => {
  vi.resetModules();
  enabled = true;
  vi.doMock('../../utils/preferences', () => ({
    getSoundEnabled: () => enabled,
    setSoundEnabled: () => {},
  }));
  ctx = fakeCtx();
  window.AudioContext = function () { return ctx; };
  sound = await import('../../utils/sound');
});

afterEach(() => {
  sound.stopEngineSound();
  delete window.AudioContext;
  vi.doUnmock('../../utils/preferences');
});

/** Every gain value the master gain node was asked for, in order. */
const gainLog = () => ctx._made
  .filter(n => n.kind === 'gain')
  .flatMap(n => n.log.filter(([p]) => p === 'gain').map(([, v]) => v));

/** The pitch of the main (sawtooth) oscillator right now. */
const pitch = () => ctx._made.filter(n => n.kind === 'osc')[0].frequency.value;

/** The pitch of the second (square) oscillator right now. */
const edge = () => ctx._made.filter(n => n.kind === 'osc')[1].frequency.value;
/** The master gain node — the first gain made — and what it was asked for. */
const masterLog = () => ctx._made.filter(n => n.kind === 'gain')[0]
  .log.filter(([p]) => p === 'gain').map(([, v]) => v);

/** Feed the engine a full-throttle run, one frame at a time, and hand back the
 *  pitch after each frame. Real setEngineSpeed, real gearbox, fake speakers. */
function drive(steps = 300) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    ctx.currentTime = i / 60;
    sound.setEngineSpeed(i / steps);
    out.push(pitch());
  }
  return out;
}

describe('the engine follows the car', () => {
  it('rises in pitch as the car pulls away', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0);
    const idle = pitch();
    sound.setEngineSpeed(0.06);
    expect(pitch()).toBeGreaterThan(idle);
  });

  it('SHIFTS — the pitch drops on the way up, and more than once', async () => {
    /**
     * The request. "Right now it just sounds like a static noise." The old map
     * was road speed straight to pitch, and this case would have found ZERO
     * drops on a full-throttle run: a note that only ever rises is a drone.
     * engineGearbox.test.js pins where the shifts land; this pins that the
     * audio actually follows them.
     */
    await sound.startEngineSound();
    const run = drive();
    const drops = run.filter((p, i) => i > 0 && p < run[i - 1] - 20).length;
    expect(drops, 'the pitch never dropped on the way to top speed — no gears')
      .toBeGreaterThanOrEqual(4);
  });

  it('still ends higher than it started', async () => {
    // Gears or not, flat out in top must sit above idle, or the sweep is a
    // series of drops that never gets anywhere.
    await sound.startEngineSound();
    const run = drive();
    expect(run.at(-1)).toBeGreaterThan(run[0] + 100);
  });

  it('LIFTS THE VOLUME FOR A MOMENT ON THE SHIFT', async () => {
    // The pitch drop is a gearchange on paper; the throttle closing under it
    // is what makes one audible. Without the lift the sweep simply restarts
    // lower and reads as the engine having been turned down.
    await sound.startEngineSound();
    drive();
    const log = masterLog();
    // The lift lasts several frames at sixty a second, so it is not a single
    // low value between two normal ones — it is a step DOWN to under half of
    // the previous frame, on the frame the gear changes, that the level then
    // climbs back out of. Count the steps: one per upshift.
    const steps = log.filter((v, i) => i > 0 && v < log[i - 1] * 0.55).length;
    expect(steps, 'no volume lift accompanied any shift').toBeGreaterThanOrEqual(3);
  });

  it('KEEPS THE SECOND OSCILLATOR OFF THE EXACT OCTAVE', async () => {
    /**
     * The other half of "static noise". Two oscillators an exact octave apart
     * are harmonically locked — no beat between them at all — and the file's
     * own header had claimed a beat for as long as the code sat at 2.000x.
     * The detune is what turns the buzz into roughness.
     */
    await sound.startEngineSound();
    sound.setEngineSpeed(0.5);
    const ratio = edge() / pitch();
    expect(ratio, 'the square is locked to an exact octave — it will buzz')
      .not.toBeCloseTo(2, 2);
    expect(ratio).toBeGreaterThan(1.95);
    expect(ratio).toBeLessThan(2.1);
  });

  it('does not start twice', async () => {
    await sound.startEngineSound();
    const n = ctx._made.length;
    await sound.startEngineSound();
    expect(ctx._made.length, 'a second engine is stacked on the first').toBe(n);
  });

  it('ignores a speed set before it started, rather than throwing', () => {
    expect(() => sound.setEngineSpeed(0.7)).not.toThrow();
  });

  it('starts nothing at all when Sound is off', async () => {
    enabled = false;
    await sound.startEngineSound();
    expect(ctx._made.length).toBe(0);
  });
});

describe('the Sound toggle reaches an engine that is already running', () => {
  it('goes silent when Sound is switched off mid-race', async () => {
    await sound.startEngineSound();
    ctx.currentTime = 1;
    sound.setEngineSpeed(0.9);
    expect(gainLog().at(-1), 'the engine was not audible to begin with')
      .toBeGreaterThan(0);

    // The player opens Settings and turns Sound off, mid-lap.
    enabled = false;
    // Past the recheck interval — see the comment on setEngineSpeed. Anything
    // inside it is allowed to still be making noise.
    ctx.currentTime = 2;
    sound.setEngineSpeed(0.9);
    expect(gainLog().at(-1), 'Sound is off and the engine is still running')
      .toBe(0);
  });

  it('comes back when Sound is switched on again', async () => {
    await sound.startEngineSound();
    enabled = false;
    ctx.currentTime = 1;
    sound.setEngineSpeed(0.9);
    expect(gainLog().at(-1)).toBe(0);

    enabled = true;
    ctx.currentTime = 2;
    sound.setEngineSpeed(0.9);
    expect(gainLog().at(-1), 'Sound is back on and the engine stayed muted')
      .toBeGreaterThan(0);
  });

  it('does not read the setting on every frame', async () => {
    /**
     * The reason the check is on a timer and not free-running. This is called
     * once per rendered frame, and getSoundEnabled reads localStorage
     * synchronously — sixty storage reads a second, on an old phone, for a
     * value that changes about never.
     *
     * Sabotage note: removing the timer and rechecking every call leaves every
     * other test in this file passing. Only this one notices.
     */
    let reads = 0;
    vi.resetModules();
    vi.doMock('../../utils/preferences', () => ({
      getSoundEnabled: () => { reads++; return true; },
      setSoundEnabled: () => {},
    }));
    ctx = fakeCtx();
    window.AudioContext = function () { return ctx; };
    const s2 = await import('../../utils/sound');
    await s2.startEngineSound();
    reads = 0;
    // A second of racing at 60fps, with the clock advancing as it really would.
    for (let f = 0; f < 60; f++) {
      ctx.currentTime = f / 60;
      s2.setEngineSpeed(0.5);
    }
    s2.stopEngineSound();
    expect(reads, 'the sound setting is being read from storage every frame')
      .toBeLessThan(10);
  });
});

describe('leaving the race', () => {
  it('stops the oscillators', async () => {
    await sound.startEngineSound();
    const oscs = ctx._made.filter(n => n.kind === 'osc');
    sound.stopEngineSound();
    for (const o of oscs) expect(o.stop).toHaveBeenCalled();
  });

  it('lets a later race start a fresh engine', async () => {
    await sound.startEngineSound();
    sound.stopEngineSound();
    const n = ctx._made.length;
    await sound.startEngineSound();
    expect(ctx._made.length, 'the second race got no engine at all')
      .toBeGreaterThan(n);
  });

  it('is safe to call when nothing is running', () => {
    expect(() => sound.stopEngineSound()).not.toThrow();
    expect(() => sound.stopEngineSound()).not.toThrow();
  });
});
