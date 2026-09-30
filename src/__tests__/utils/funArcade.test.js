/**
 * funArcade.test.js — the for-fun mode, and the one thing that makes it safe.
 *
 * "Can we make it so that a user can play the mini games for fun? Like over
 * and over? And have like a leaderboard of most in a row, a forever record?"
 *
 * THE TRIALS ARE THE HALF OF A RESCUE THAT DECIDES THE BIGGEST ORDINARY
 * PAYOUT IN THE GAME, and the only thing between a player and that payout is
 * that a rescue needs a capture first — hours of waiting and an unlucky roll.
 * So the single most important property of a mode that hands those same
 * minigames out on demand is that it pays NOTHING, and most of this file is
 * about holding that rather than about the streak arithmetic.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';

const h = vi.hoisted(() => ({ writes: [], docs: {} }));

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  doc: (_db, col, id) => ({ col, id }),
  setDoc: async (ref, data) => { h.writes.push({ ref, data }); },
  updateDoc: async (ref, data) => { h.writes.push({ ref, data }); },
  getDoc: async (ref) => ({
    exists: () => h.docs[`${ref.col}/${ref.id}`] !== undefined,
    data: () => h.docs[`${ref.col}/${ref.id}`],
  }),
  getDocs: async () => ({ docs: (h.docs.__board || []).map(r => ({ id: r.uid, data: () => r })) }),
  collection: (_db, col) => ({ col }),
  query: (...a) => a, orderBy: (...a) => a, limit: (...a) => a,
  serverTimestamp: () => ({ server: true }),
}));

const a = await import('../../utils/turtle/funArcade');
const { TRIALS } = await import('../../utils/turtle/escapeTrials');

beforeEach(() => { h.writes.length = 0; h.docs = {}; });

describe('the arcade pays nothing, which is the whole design', () => {
  it('HAS NO COIN PATH IN THE FILE AT ALL', () => {
    /**
     * Read as TEXT on purpose. A behavioural test can only prove that the
     * paths it thought of do not pay; this proves there is nothing in the file
     * that could. If a future change wants to pay from here it has to delete
     * this case, which is exactly the moment somebody should think about it.
     */
    const src = fs.readFileSync('src/utils/turtle/funArcade.js', 'utf8');
    for (const forbidden of ['coins', 'increment(', 'logCoins', 'lifetime']) {
      expect(src.includes(forbidden), `funArcade.js mentions ${forbidden}`).toBe(false);
    }
    const screen = fs.readFileSync('src/pages/games/turtle/tycoon/Arcade.jsx', 'utf8');
    for (const forbidden of ['coins', 'logCoins', 'claimQuest', 'resolveEscape']) {
      expect(screen.includes(forbidden), `Arcade.jsx mentions ${forbidden}`).toBe(false);
    }
  });

  it('WRITES ONLY TO ITS OWN COLLECTION, never to the money document', async () => {
    h.docs['funStreaks/me'] = { best: 2 };
    await a.recordFunStreak('me', 4);
    expect(h.writes.length).toBeGreaterThan(0);
    for (const w of h.writes) {
      expect(w.ref.col, 'the arcade wrote to the user document').toBe('funStreaks');
      expect(Object.keys(w.data).sort()).toEqual(['at', 'best']);
    }
  });
});

describe('the run gets harder as it goes', () => {
  it('CLIMBS A BAND EVERY THIRD WIN, to the grand-road difficulty', () => {
    // A run stuck at band 1 would end when somebody got bored, and "most in a
    // row" would be a measure of patience rather than of skill.
    expect(a.funBand(0)).toBe(1);
    expect(a.funBand(2)).toBe(1);
    expect(a.funBand(3)).toBe(2);
    expect(a.funBand(14)).toBe(5);
    expect(a.funBand(999)).toBe(a.FUN_MAX_BAND);
    // Monotonic, or a longer run could get easier.
    for (let n = 1; n < 60; n += 1) {
      expect(a.funBand(n)).toBeGreaterThanOrEqual(a.funBand(n - 1));
    }
  });

  it('NEVER DEALS A TRIAL HARDER THAN THE BAND', () => {
    // The same rule the escape's own picker follows. A band-1 player handed
    // Against the current would lose a run to a trial the game says they
    // should not have seen yet.
    for (let streak = 0; streak < 40; streak += 1) {
      for (let r = 0; r < 40; r += 1) {
        const t = a.pickFunTrial(streak, () => r / 40, null);
        expect(t, `nothing dealt at streak ${streak}`).toBeTruthy();
        expect(t.hardness, `${t.id} at band ${a.funBand(streak)}`)
          .toBeLessThanOrEqual(a.funBand(streak));
      }
    }
  });

  it('DOES NOT DEAL THE SAME TRIAL TWICE RUNNING', () => {
    // Unlucky and broken look identical from the player's side.
    for (const t of TRIALS) {
      for (let r = 0; r < 30; r += 1) {
        const next = a.pickFunTrial(20, () => r / 30, t.id);
        expect(next.id, `${t.id} was dealt again immediately`).not.toBe(t.id);
      }
    }
  });

  it('still deals SOMETHING when only one trial qualifies', () => {
    // Band 1 has a short list, and excluding the last one played can empty it.
    // Dealing nothing would be a blank screen with no way out of it.
    expect(a.pickFunTrial(0, () => 0.5, 'lockpick')).toBeTruthy();
    const onlyOne = TRIALS.filter(t => t.hardness <= 1).map(t => t.id);
    for (const id of onlyOne) expect(a.pickFunTrial(0, () => 0.9, id)).toBeTruthy();
  });
});

describe('the forever record', () => {
  it('WALKS UP ONE AT A TIME, because that is what the rule allows', async () => {
    /**
     * The rule lets `best` rise by exactly one per write — a record of N costs
     * N round trips instead of one forged number. So a run of 12 against a
     * stored 9 has to walk 10, 11, 12. A single write of 12 would be refused
     * by the server and the player would silently keep a record of 9.
     */
    h.docs['funStreaks/me'] = { best: 9 };
    const out = await a.recordFunStreak('me', 12);
    expect(out).toBe(12);
    expect(h.writes.map(w => w.data.best)).toEqual([10, 11, 12]);
  });

  it('WRITES NOTHING WHEN THE RUN DID NOT BEAT THE RECORD', async () => {
    // An ordinary session is mostly runs that beat nothing, and one write per
    // win would be a write every few seconds for as long as somebody plays.
    h.docs['funStreaks/me'] = { best: 20 };
    expect(await a.recordFunStreak('me', 20)).toBeNull();
    expect(await a.recordFunStreak('me', 3)).toBeNull();
    expect(h.writes, 'a losing run still wrote').toEqual([]);
  });

  it('writes nothing for a run of zero, or no player', async () => {
    expect(await a.recordFunStreak('me', 0)).toBeNull();
    expect(await a.recordFunStreak(null, 5)).toBeNull();
    expect(await a.recordFunStreak('me', NaN)).toBeNull();
    expect(h.writes).toEqual([]);
  });

  it('STARTS AT ONE for a player who has never finished a run', async () => {
    // No document yet, which is why the write is a merging set rather than an
    // update — update on a missing document throws.
    const out = await a.recordFunStreak('me', 2);
    expect(out).toBe(2);
    expect(h.writes.map(w => w.data.best)).toEqual([1, 2]);
  });

  it('IS CAPPED, so the board cannot be made silly', async () => {
    h.docs['funStreaks/me'] = { best: a.FUN_MAX_STREAK - 1 };
    expect(await a.recordFunStreak('me', 99999)).toBe(a.FUN_MAX_STREAK);
    expect(h.writes).toHaveLength(1);
  });

  it('keeps what landed when a write is refused part way up', async () => {
    // A partial record has to be a smaller TRUE number rather than a wrong
    // one, which is why the walk goes upwards.
    h.docs['funStreaks/me'] = { best: 4 };
    const { setDoc } = await import('firebase/firestore');
    let n = 0;
    vi.mocked?.(setDoc);
    const real = setDoc;
    const patched = async (ref, data) => {
      n += 1;
      if (n > 2) throw new Error('refused');
      return real(ref, data);
    };
    // Swap the module's export for this case only.
    const mod = await import('firebase/firestore');
    const original = mod.setDoc;
    mod.setDoc = patched;
    try {
      const out = await a.recordFunStreak('me', 9);
      expect(out, 'a refused write threw away what had landed').toBe(6);
    } finally { mod.setDoc = original; }
  });
});

describe('the board', () => {
  it('SORTS BY THE RECORD AND DROPS EMPTY ROWS', async () => {
    h.docs.__board = [{ uid: 'a', best: 9 }, { uid: 'b', best: 0 }, { uid: 'c', best: 4 }];
    const board = await a.fetchFunBoard();
    expect(board.map(r => r.uid)).toEqual(['a', 'c']);
    expect(board[0].best).toBe(9);
  });

  it('CARRIES NO NAME, which is where the last bad bug of this shape came from',
    async () => {
      /**
       * A player writes their own row, so a name kept in it would be a name
       * they chose for a list everybody reads — the exact shape that let a
       * room-chat message be posted under somebody else's name and face. The
       * screen reads names from `users/{uid}` instead.
       */
      h.docs.__board = [{ uid: 'a', best: 9, displayName: 'Impostor' }];
      const board = await a.fetchFunBoard();
      expect(Object.keys(board[0]).sort()).toEqual(['best', 'uid']);
    });

  it('READS A NAME FROM THE USER DOCUMENT, not from the row', async () => {
    h.docs['users/a'] = { displayName: 'Jackson' };
    const names = await a.fetchBoardNames(['a', 'missing']);
    expect(names.a).toBe('Jackson');
    expect(names.missing).toBeUndefined();
  });
});

describe('the rules agree with the client', () => {
  it('HOLDS THE CAP AND THE ONE-STEP RULE EQUAL TO firestore.rules', () => {
    // The rules cannot import, so the cap is a literal in both places. A
    // mismatch means an honest player's record is refused at a number nothing
    // on screen explains.
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const block = /match \/funStreaks\/\{uid\}[\s\S]*?\n {4}\}/.exec(rules);
    expect(block, 'there is no funStreaks block in the rules').toBeTruthy();
    const cap = /get\('best', 0\) <= (\d+)/.exec(block[0]);
    expect(cap, 'the rules put no ceiling on a record').toBeTruthy();
    expect(Number(cap[1]), 'the cap drifted from FUN_MAX_STREAK')
      .toBe(a.FUN_MAX_STREAK);
    // And the step really is one, which is the whole bound.
    expect(block[0]).toContain("resource.data.get('best', 0) + 1");
  });
});
