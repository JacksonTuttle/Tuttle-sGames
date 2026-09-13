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
import fs from 'node:fs';

/* A WebAudio stand-in that records what was asked of it. jsdom has no audio at
   all, so without this every function under test takes its `catch` and passes
   for the wrong reason — which is the classic vacuous shape for sound tests. */
function fakeCtx() {
  const made = [];
  const param = (name, owner) => ({
    value: 0,
    _name: name,
    setTargetAtTime: vi.fn(function (v) { owner.log.push([name, v]); this.value = v; }),
    // The tow's spool is scheduled as a ramp in one call rather than driven a
    // frame at a time; both ends are recorded so a test can see the sweep.
    setValueAtTime: vi.fn(function (v) { owner.log.push([name, v]); this.value = v; }),
    exponentialRampToValueAtTime: vi.fn(function (v) { owner.log.push([`${name}:ramp`, v]); this.value = v; }),
    // The flag fades its notes IN with a linear ramp. Left off, the first
    // call threw inside the one-shot's try/catch after a single oscillator,
    // and three cases failed for a method the real AudioParam has always had.
    linearRampToValueAtTime: vi.fn(function (v) { owner.log.push([`${name}:ramp`, v]); this.value = v; }),
  });
  const mk = (kind) => {
    // connect() returns its DESTINATION, as Web Audio's does — a fake that
    // returned the source would chain `a.connect(b).connect(c)` as a→b, a→c
    // and any assertion on the wiring would be describing a graph that does
    // not exist in the browser.
    const node = { kind, log: [], connect: vi.fn((to) => to), start: vi.fn(), stop: vi.fn() };
    if (kind === 'gain') node.gain = param('gain', node);
    else node.frequency = param('frequency', node);
    // The tyre squeal runs through a bandpass, which has a Q as well.
    if (kind === 'filter') node.Q = param('Q', node);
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
    createBiquadFilter: () => mk('filter'),
    // The rumble is a looped noise buffer. A real sampleRate so the buffer
    // length is a real number; getChannelData hands back something writable.
    sampleRate: 48000,
    createBuffer: (_ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => mk('noise'),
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
  sound = await import('../../utils/engineSound');
});

afterEach(() => {
  sound.stopEngineSound();
  delete window.AudioContext;
  vi.doUnmock('../../utils/preferences');
});

/**
 * Every gain value the MASTER gain node was asked for, in order.
 *
 * The master is the first gain node made. This used to flatten every gain
 * node's log and only meant "the master" by accident — it was the only one
 * setEngineSpeed ever wrote to. The tyre squeal has a gain of its own, written
 * after the master's every frame, so `.at(-1)` on the flattened list became the
 * squeal's level and two Sound-toggle cases failed for a wheel that was
 * straight.
 */
const gainLog = () => ctx._made.filter(n => n.kind === 'gain')[0]
  .log.filter(([p]) => p === 'gain').map(([, v]) => v);

/** The pitch of the main (sawtooth) oscillator right now. */
const pitch = () => ctx._made.filter(n => n.kind === 'osc')[0].frequency.value;

/** The pitch of the second (square) oscillator right now. */
const edge = () => ctx._made.filter(n => n.kind === 'osc')[1].frequency.value;
const masterLog = gainLog;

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

/** The tyre squeal's own gain node — the one fed by the bandpass filter — and
 *  the level it currently sits at. Found by wiring rather than by creation
 *  order, so a reordering of startEngineSound cannot make this read the
 *  engine's gain and pass for the wrong node. */
const squealLevel = () => {
  const filter = ctx._made.find(n => n.kind === 'filter');
  const target = filter.connect.mock.calls[0][0];
  return target.gain.value;
};

describe('THE TYRES SQUEAL IN THE CORNERS — the second request', () => {
  it('are silent on the straight, however fast', async () => {
    // The control. A squeal that played at speed regardless of the wheel is
    // a second engine, and every case below would pass on it.
    await sound.startEngineSound();
    sound.setEngineSpeed(1, 0);
    expect(squealLevel()).toBe(0);
  });

  it('are silent on a gentle corner', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.5, 0.25);
    expect(squealLevel(), 'a quarter turn at half speed squeals — that is '
      + 'every corner on the track, and Sound gets switched off').toBe(0);
  });

  it('SCREECH ON A HARD CORNER AT SPEED', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.9, 0.9);
    expect(squealLevel()).toBeGreaterThan(0);
  });

  it('get louder the harder the corner', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.75, 0.75);
    const some = squealLevel();
    sound.setEngineSpeed(1, 1);
    expect(some).toBeGreaterThan(0);
    expect(squealLevel()).toBeGreaterThan(some);
  });

  it('do not care which way the car turns', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.9, -0.9);
    const left = squealLevel();
    sound.setEngineSpeed(0.9, 0.9);
    expect(left).toBeGreaterThan(0);
    expect(squealLevel()).toBeCloseTo(left, 9);
  });

  it('are NOT lifted with the engine on a shift', async () => {
    // Tyres do not care what gear you are in. The squeal has its own gain so
    // the upshift lift does not put a hiccup in the middle of a corner.
    await sound.startEngineSound();
    sound.setEngineSpeed(0.9, 0.9);
    const before = squealLevel();
    // Drive through a shift point while still cornering.
    ctx.currentTime = 1;
    sound.setEngineSpeed(0.95, 0.9);
    expect(squealLevel()).toBeGreaterThanOrEqual(before * 0.99);
  });

  it('ARE WIRED STRAIGHT TO THE SPEAKERS, not under the engine gain', async () => {
    // Read off the graph, because the level assertions above cannot see it:
    // a squeal routed through the engine's gain would still report its own
    // gain node at full level while being lifted on every shift and scaled
    // by the throttle underneath.
    await sound.startEngineSound();
    const filter = ctx._made.find(n => n.kind === 'filter');
    const squealGain = filter.connect.mock.calls[0][0];
    expect(squealGain.connect.mock.calls[0][0],
      'the tyres are chained under the engine gain').toBe(ctx.destination);
  });

  it('go quiet when Sound is switched off mid-corner', async () => {
    await sound.startEngineSound();
    ctx.currentTime = 1;
    sound.setEngineSpeed(0.9, 0.9);
    expect(squealLevel()).toBeGreaterThan(0);
    enabled = false;
    ctx.currentTime = 2;   // past the recheck interval
    sound.setEngineSpeed(0.9, 0.9);
    expect(squealLevel(), 'the tyres kept squealing with Sound off').toBe(0);
  });

  it('still run an engine for a caller that passes no steer', async () => {
    // The hook and any older call site pass speed alone.
    await sound.startEngineSound();
    expect(() => sound.setEngineSpeed(0.5)).not.toThrow();
    expect(squealLevel()).toBe(0);
    expect(pitch()).toBeGreaterThan(0);
  });
});

/** The rumble's gain node — found by wiring from the noise source. */
const rumbleLevel = () => {
  const noise = ctx._made.find(n => n.kind === 'noise');
  const filter = noise.connect.mock.calls[0][0];
  return filter.connect.mock.calls[0][0].gain.value;
};

describe('THE GRASS RUMBLES — the third request', () => {
  it('is silent on the road, however fast and however hard the corner', async () => {
    // The control: a rumble tied to speed or to steering is a second engine.
    await sound.startEngineSound();
    sound.setEngineSpeed(1, 1, 0);
    expect(rumbleLevel()).toBe(0);
  });

  it('RUMBLES ON THE GRASS AT SPEED', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.7, 0, 0.6);
    expect(rumbleLevel()).toBeGreaterThan(0);
  });

  it('is silent parked on the grass', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0, 0, 1);
    expect(rumbleLevel(), 'a car sitting still on the grass is rumbling').toBe(0);
  });

  it('gets louder the further off the road', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.7, 0, 0.3);
    const near = rumbleLevel();
    sound.setEngineSpeed(0.7, 0, 1);
    expect(near).toBeGreaterThan(0);
    expect(rumbleLevel()).toBeGreaterThan(near);
  });

  it('IS NOISE, NOT A NOTE — a looped buffer, not another oscillator', async () => {
    // Gravel under a tyre has no pitch in it; a low sawtooth standing in for it
    // reads as a second engine idling. Read off the graph.
    await sound.startEngineSound();
    const noise = ctx._made.find(n => n.kind === 'noise');
    expect(noise, 'the rumble is not a buffer source').toBeTruthy();
    expect(noise.loop).toBe(true);
    expect(noise.start).toHaveBeenCalled();
  });

  it('is wired straight to the speakers, not under the engine gain', async () => {
    await sound.startEngineSound();
    const noise = ctx._made.find(n => n.kind === 'noise');
    const filter = noise.connect.mock.calls[0][0];
    const gainNode = filter.connect.mock.calls[0][0];
    expect(gainNode.connect.mock.calls[0][0]).toBe(ctx.destination);
  });

  it('goes quiet when Sound is switched off on the grass', async () => {
    await sound.startEngineSound();
    ctx.currentTime = 1;
    sound.setEngineSpeed(0.7, 0, 1);
    expect(rumbleLevel()).toBeGreaterThan(0);
    enabled = false;
    ctx.currentTime = 2;
    sound.setEngineSpeed(0.7, 0, 1);
    expect(rumbleLevel(), 'the grass kept rumbling with Sound off').toBe(0);
  });

  it('is stopped with the rest of the engine', async () => {
    await sound.startEngineSound();
    const noise = ctx._made.find(n => n.kind === 'noise');
    sound.stopEngineSound();
    expect(noise.stop, 'the rumble outlives the engine').toHaveBeenCalled();
  });
});

/** The tow's oscillator — the sine — and its gain, found by wiring. */
const boostOsc = () => ctx._made.find(n => n.kind === 'osc' && n.type === 'sine');
const boostLevelNow = () => boostOsc().connect.mock.calls[0][0].gain.value;

describe('THE TOW WHINES — the boost', () => {
  it('is silent with no tow, however fast', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(1, 0, 0, 0);
    expect(boostLevelNow()).toBe(0);
  });

  it('SOUNDS WHILE THE TOW LASTS', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(boostLevelNow()).toBeGreaterThan(0);
    sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(boostLevelNow()).toBeGreaterThan(0);
    sound.setEngineSpeed(0.8, 0, 0, 0);
    expect(boostLevelNow()).toBe(0);
  });

  it('is silent for a tow on a crawling car', async () => {
    await sound.startEngineSound();
    sound.setEngineSpeed(0.05, 0, 0, 1);
    expect(boostLevelNow()).toBe(0);
  });

  it('SPOOLS UP ONCE when the tow engages, and does not restart every frame', async () => {
    // The ear knows a turbo by the sweep. Restarted on every frame of the
    // tow it would never get past its first few milliseconds.
    await sound.startEngineSound();
    const osc = boostOsc();
    const ramps = () => osc.log.filter(([p]) => p === 'frequency:ramp').length;
    sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(ramps(), 'no spool on engage').toBe(1);
    for (let i = 0; i < 20; i++) sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(ramps(), 'the spool restarts on every frame of the tow').toBe(1);
    // The sweep goes UP.
    const [, from] = osc.log.find(([p]) => p === 'frequency');
    const [, to] = osc.log.find(([p]) => p === 'frequency:ramp');
    expect(to).toBeGreaterThan(from * 1.5);
  });

  it('spools again on the NEXT tow', async () => {
    await sound.startEngineSound();
    const osc = boostOsc();
    const ramps = () => osc.log.filter(([p]) => p === 'frequency:ramp').length;
    sound.setEngineSpeed(0.8, 0, 0, 1);
    sound.setEngineSpeed(0.8, 0, 0, 0);
    sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(ramps()).toBe(2);
  });

  it('is a clean sine, above the rough notes, wired to the speakers', async () => {
    await sound.startEngineSound();
    const osc = boostOsc();
    expect(osc, 'the tow is not a sine').toBeTruthy();
    expect(osc.connect.mock.calls[0][0].connect.mock.calls[0][0]).toBe(ctx.destination);
  });

  it('goes quiet when Sound is switched off mid-tow', async () => {
    await sound.startEngineSound();
    ctx.currentTime = 1;
    sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(boostLevelNow()).toBeGreaterThan(0);
    enabled = false;
    ctx.currentTime = 2;
    sound.setEngineSpeed(0.8, 0, 0, 1);
    expect(boostLevelNow()).toBe(0);
  });

  it('is stopped with the rest of the engine', async () => {
    await sound.startEngineSound();
    const osc = boostOsc();
    sound.stopEngineSound();
    expect(osc.stop).toHaveBeenCalled();
  });
});

describe('HITTING ANOTHER CAR — the crash', () => {
  /** Every gain node made AFTER the engine's own, i.e. by the one-shot. */
  const oneShotGains = (before) => ctx._made.slice(before).filter(n => n.kind === 'gain');
  const peak = (before) => Math.max(...oneShotGains(before)
    .flatMap(n => n.log.filter(([p]) => p === 'gain').map(([, v]) => v)));

  it('PLAYS A SHORT BURST OF NOISE with a knock under it', async () => {
    const before = ctx._made.length;
    await sound.playCarBumpSound(0.6);
    const made = ctx._made.slice(before);
    const noise = made.find(n => n.kind === 'noise');
    expect(noise, 'no noise burst — the bump is silent').toBeTruthy();
    expect(noise.start).toHaveBeenCalled();
    expect(noise.stop).toHaveBeenCalled();
    expect(made.find(n => n.kind === 'osc' && n.type === 'sine'), 'no knock under it').toBeTruthy();
  });

  it('is louder the harder the hit, and AUDIBLE FOR A TOUCH AT A STANDSTILL', async () => {
    // Being nudged while stopped is an impact of zero. A version of this case
    // that asked for "more than nothing" at 5% speed passed with the floor
    // removed, because a square root of 0.05 is still more than nothing —
    // the floor is the whole reason a touch is HEARD, so it is asked for at
    // the one impact where nothing else contributes, and as a real level.
    let before = ctx._made.length;
    await sound.playCarBumpSound(0);
    const touch = peak(before);
    before = ctx._made.length;
    await sound.playCarBumpSound(1);
    const crash = peak(before);
    expect(touch, 'a touch at a standstill is inaudible').toBeGreaterThan(0.1);
    expect(crash).toBeGreaterThan(touch * 1.5);
  });

  it('is over in under a fifth of a second — a clunk, not the DNF crash', async () => {
    const before = ctx._made.length;
    ctx.currentTime = 3;
    await sound.playCarBumpSound(0.8);
    const noise = ctx._made.slice(before).find(n => n.kind === 'noise');
    const stopAt = noise.stop.mock.calls[0][0];
    expect(stopAt - 3).toBeLessThan(0.2);
  });

  it('plays nothing with Sound off', async () => {
    enabled = false;
    const before = ctx._made.length;
    await sound.playCarBumpSound(1);
    expect(ctx._made.length).toBe(before);
  });

  it('does not need the engine running', async () => {
    // A bump can land in the frame after the flag, once the engine is stopped.
    await expect(sound.playCarBumpSound(0.5)).resolves.toBeUndefined();
  });

  it('IS KEYED OFF THE BUMP COUNT IN BOTH GRAND PRIX LOOPS', () => {
    // Like the wall thump. A loop that resolved collisions and never looked at
    // the count would leave that mode's hits silent with nothing to say why.
    for (const file of ['src/pages/games/grandPrix/GrandPrixRace.jsx',
      'src/pages/games/grandPrix/GrandPrixAIGame.jsx']) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${file} never plays the bump`).toMatch(
        /const bumpsBefore = myRs\.bumps \|\| 0;[\s\S]{0,200}resolveCarCollisions\([\s\S]{0,120}if \(\(myRs\.bumps \|\| 0\) > bumpsBefore\) playCarBumpSound\(myRs\.lastBumpSpeed\)/);
    }
  });
});

describe('CROSSING THE FINISH LINE — the flag', () => {
  const madeAfter = (before) => ctx._made.slice(before);
  const oscsAfter = (before) => madeAfter(before).filter(n => n.kind === 'osc');

  it('PLAYS A FANFARE, not a two-note chime', async () => {
    // playBJWinSound is two triangle notes. A race is not a hand; the flag has
    // to be more than the sound that pays one.
    const before = ctx._made.length;
    await sound.playFinishLineSound();
    const oscs = oscsAfter(before);
    expect(oscs.length, 'fewer notes than the blackjack chime it replaced').toBeGreaterThanOrEqual(4);
    expect(oscs.every(o => o.start.mock.calls.length === 1)).toBe(true);
  });

  it('climbs — every note higher than the one before, and ends on top', async () => {
    const before = ctx._made.length;
    await sound.playFinishLineSound();
    const notes = oscsAfter(before).filter(o => o.type === 'triangle').map(o => o.frequency.value);
    for (let i = 1; i < notes.length; i++) {
      expect(notes[i], `note ${i} does not rise`).toBeGreaterThan(notes[i - 1]);
    }
    expect(notes.at(-1)).toBeGreaterThan(notes[0] * 1.8);
  });

  it('holds the last note longer than it takes to play the rest', async () => {
    // The flag is the held note; the run-up is just how it gets there.
    const before = ctx._made.length;
    ctx.currentTime = 5;
    await sound.playFinishLineSound();
    const stops = oscsAfter(before).map(o => o.stop.mock.calls[0][0] - 5);
    const total = Math.max(...stops);
    expect(total, 'over as fast as a beep').toBeGreaterThan(0.8);
    expect(total).toBeLessThan(2);
  });

  it('plays nothing with Sound off', async () => {
    enabled = false;
    const before = ctx._made.length;
    await sound.playFinishLineSound();
    expect(ctx._made.length).toBe(before);
  });

  it('IS WHAT ALL THREE RACING SCREENS PLAY AT THE FLAG, and the chime is gone', () => {
    for (const file of ['src/pages/games/dailyRacer/DailyRacerGame.jsx',
      'src/pages/games/grandPrix/GrandPrixRace.jsx',
      'src/pages/games/grandPrix/GrandPrixAIGame.jsx']) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src, `${file} does not play the flag`).toMatch(/playFinishLineSound\(\)/);
      expect(src, `${file} still borrows the blackjack chime`).not.toMatch(/playBJWinSound/);
    }
  });

  it('is announced once per finish in Grand Prix, not once per frame', () => {
    // The loop runs sixty times a second in the finished phase too (the car
    // keeps lapping under AI control). The flag is gated on _announcedFinish
    // exactly as the chime was; without that gate it would be a siren.
    for (const file of ['src/pages/games/grandPrix/GrandPrixRace.jsx',
      'src/pages/games/grandPrix/GrandPrixAIGame.jsx']) {
      const src = fs.readFileSync(file, 'utf8');
      expect(src).toMatch(/!myRs\._announcedFinish\) \{\s*myRs\._announcedFinish = true;[\s\S]{0,120}playFinishLineSound\(\)/);
    }
  });
});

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
    const s2 = await import('../../utils/engineSound');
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
