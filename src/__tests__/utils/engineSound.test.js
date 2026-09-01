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

describe('the engine follows the car', () => {
  it('rises in pitch with speed', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0);
    const idle = pitch();
    sound.setEngineSpeed(0.5);
    const half = pitch();
    sound.setEngineSpeed(1);
    const flat = pitch();
    expect(half).toBeGreaterThan(idle);
    expect(flat).toBeGreaterThan(half);
  });

  it('gives the top half of the range most of the pitch', async () => {
    // Deliberately not linear: a driver spends most of a lap in the top half of
    // the speed range, so a linear map spends most of the race in a narrow band
    // and stops sounding like it is responding to anything.
    await sound.startEngineSound();
    sound.setEngineSpeed(0); const a = pitch();
    sound.setEngineSpeed(0.5); const b = pitch();
    sound.setEngineSpeed(1); const c = pitch();
    expect(c - b, 'the pitch map is linear — the top of the range does nothing')
      .toBeGreaterThan((b - a) * 1.5);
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
