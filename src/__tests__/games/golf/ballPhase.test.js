/**
 * ballPhase.test.js — the save and the auto-club, which used to exist twice.
 *
 * The daily round and the tournament round share a 160-line play screen that
 * was, until this, two copies. Almost all of it is HUD markup where drift
 * would be cosmetic. This handler is the part that is not: it saves the round
 * and it picks the club you swing with next. The two copies differed in one
 * token — the save key — and were otherwise identical, so fixing the
 * auto-club in the daily and missing this copy would have left a tournament
 * round playing a different game from the daily, on the same holes, with the
 * same physics, and nothing on screen saying so.
 *
 * IT IS TESTED HERE RATHER THAN THROUGH A SCREEN because a screen test cannot
 * reach it. The handler fires when the ball comes to rest inside a WebGL scene
 * that jsdom does not run and that every render test mocks out. As a plain
 * factory over three refs and two setters, it needs no renderer at all.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ saved: [], club: 'wedge' }));

vi.mock('../../../pages/games/dailyGolf/utils/persistence', () => ({
  saveProgress: (...a) => { h.saved.push(a); },
}));
vi.mock('../../../pages/games/dailyGolf/utils/physics', () => ({
  autoSelectClub: () => h.club,
}));

const { makeBallPhaseHandler } = await import('../../../pages/games/dailyGolf/utils/ballPhase');

/** A ball at rest, `d` units from the cup, having taken `strokes` shots. */
const gameState = (strokes, d = 30) => ({
  ball: { x: d, y: 0 },
  hole: { cup: { x: 0, y: 0 } },
  strokes,
});

const build = (over = {}) => {
  const calls = { dist: [], club: [] };
  const handler = makeBallPhaseHandler({
    saveKey: 'the-key',
    gsRef: { current: gameState(1) },
    uiHoleIdxRef: { current: 4 },
    holeStrokesRef: { current: [3, 4, 5] },
    courseVersionRef: { current: 7 },
    setUiDist: (v) => calls.dist.push(v),
    setClub: (v) => calls.club.push(v),
    ...over,
  });
  return { handler, calls };
};

beforeEach(() => { h.saved = []; h.club = 'wedge'; });

describe('what happens when the ball stops', () => {
  it('SAVES THE ROUND UNDER THE KEY IT WAS GIVEN', () => {
    // The one thing that differed between the two copies, and therefore the
    // one thing most likely to be wrong now they are one.
    const { handler } = build();
    handler('idle');
    expect(h.saved, 'coming to rest saved nothing').toHaveLength(1);
    expect(h.saved[0][0], 'saved under the wrong key').toBe('the-key');
  });

  it('SAVES WHERE THE BALL ACTUALLY IS, and how many shots it took', () => {
    const { handler } = build({ gsRef: { current: gameState(3, 12) } });
    handler('idle');
    const [, holeIdx, holeStrokes, ballState, version] = h.saved[0];
    expect(holeIdx, 'saved the wrong hole').toBe(4);
    expect(holeStrokes).toEqual([3, 4, 5]);
    expect(ballState).toEqual({ x: 12, y: 0, strokes: 3 });
    expect(version, 'the course version was dropped').toBe(7);
  });

  it('READS THE REFS AT CALL TIME, NOT AT INSTALL TIME', () => {
    // The handler is built once and called for the rest of the round. Closing
    // over the VALUES instead of the refs would save hole 1's numbers on every
    // hole — which is why they were refs in the components in the first place,
    // and exactly what a tidy-up that "simplified" them to arguments would
    // silently undo.
    const holeIdxRef = { current: 0 };
    const { handler } = build({ uiHoleIdxRef: holeIdxRef });
    handler('idle');
    holeIdxRef.current = 11;
    handler('idle');
    expect(h.saved.map(a => a[1]), 'the handler froze the hole it was built on')
      .toEqual([0, 11]);
  });

  it('PICKS THE NEXT CLUB', () => {
    const { calls } = build();
    build().handler('idle');
    const b = build();
    b.handler('idle');
    expect(b.calls.club, 'the auto-club never fired').toEqual(['wedge']);
    expect(calls.club).toEqual([]);       // this one was never called
  });

  it('leaves the club alone when there is no better one', () => {
    h.club = null;
    const { handler, calls } = build();
    handler('idle');
    expect(calls.club, 'it set the club to nothing').toEqual([]);
  });

  it('SAVES NOTHING BEFORE THE FIRST SHOT', () => {
    // A round saved at stroke zero would make "resume" offer to put somebody
    // back on a tee they had never left — and on the tournament side that
    // reads as an attempt already spent.
    const { handler, calls } = build({ gsRef: { current: gameState(0, 40) } });
    handler('idle');
    expect(h.saved, 'a round with no shots in it was saved').toHaveLength(0);
    // The yardage still updates — that is the state a hole opens in.
    expect(calls.dist, 'the opening yardage was not shown').toEqual([40]);
  });

  it('ONLY COMMITS WHEN THE BALL IS AT REST', () => {
    // Anywhere earlier and a ball still in the air is saved as its landing
    // place, so a reload would resume from a spot it never reached.
    const { handler } = build();
    for (const phase of ['flying', 'rolling', 'water', 'trees', 'aiming']) handler(phase);
    expect(h.saved, `${'flying/rolling/water/trees'} committed a shot`).toHaveLength(0);
  });

  it('does nothing at all when there is no game state yet', () => {
    const { handler, calls } = build({ gsRef: { current: null } });
    expect(() => handler('idle')).not.toThrow();
    expect(h.saved).toHaveLength(0);
    expect(calls.dist).toEqual([]);
  });

  it('measures the yardage to the cup, not to the tee', () => {
    const { handler, calls } = build({
      gsRef: { current: { ball: { x: 3, y: 4 }, hole: { cup: { x: 0, y: 0 } }, strokes: 1 } },
    });
    handler('idle');
    expect(calls.dist, 'the distance is not the ball-to-cup one').toEqual([5]);
  });

  it('CUES THE RIGHT SOUND FOR THE RIGHT PHASE', () => {
    const rang = [];
    const sounds = {
      hit: () => rang.push('hit'),
      splash: () => rang.push('splash'),
      cup: () => rang.push('cup'),
    };
    const { handler, calls } = build({ sounds });
    handler('flying'); handler('rolling');
    handler('water'); handler('trees');
    handler('scored');
    expect(rang).toEqual(['hit', 'hit', 'splash', 'splash', 'cup']);
    // Holing out zeroes the yardage — otherwise the readout keeps showing the
    // distance from wherever the ball was when it dropped.
    expect(calls.dist, 'the yardage did not reset when it went in').toEqual([0]);
  });

  it('survives being given no sounds at all', () => {
    // The factory takes them injected so a test does not need the audio layer.
    // A screen that forgot to pass them should go quiet, not crash.
    const { handler } = build({ sounds: {} });
    expect(() => { handler('flying'); handler('scored'); handler('idle'); }).not.toThrow();
  });
});
