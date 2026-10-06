/**
 * entrySubmitRefusal.test.js — a round's words that do not reach the room say
 * so, instead of vanishing.
 *
 * ── WHY THIS MATTERS MORE THAN IT LOOKS ─────────────────────────────────────
 *
 * `submitEntry` was one `setDoc` whose rejection the caller threw away. An
 * entry that does not arrive is not a cosmetic loss: the host names the reveal
 * from the entries it HAS, so a missing one takes that player out of the
 * steps, out of the shared-word attributions and out of the winner card. The
 * room reveals as though they never played, and somebody who lost the round
 * is crowned — "it shows as if that person played by themselves", and from the
 * other side, "I obviously lost but it shows I won".
 *
 * It is the third time this exact shape has cost something here: the casino
 * settlement swallowed refused payouts, the ready button swallowed refused
 * presses, and this swallowed a whole round.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ fail: 0, writes: [], errors: [] }));

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'pal' } } }));
vi.mock('firebase/firestore', async (io) => ({
  ...(await io()),
  doc: (_db, ...segs) => ({ path: segs.join('/') }),
  collection: (_db, ...segs) => ({ path: segs.join('/') }),
  setDoc: async (ref, data) => {
    if (h.fail > 0) { h.fail -= 1; throw new Error('Missing or insufficient permissions.'); }
    h.writes.push({ path: ref.path, data });
  },
  updateDoc: async () => {}, getDoc: async () => ({ exists: () => false }),
  getDocs: async () => ({ docs: [] }), deleteDoc: async () => {},
  onSnapshot: () => () => {}, serverTimestamp: () => 'NOW', deleteField: () => 'DEL',
}));
vi.mock('../../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));
vi.mock('../../../utils/social/setLobbyReady', () => ({ setLobbyReady: async () => true }));

const { submitEntry } = await import('../../../pages/games/wordHunt/utils/wordHuntRoomStore');

beforeEach(() => { h.fail = 0; h.writes = []; h.errors = []; });

describe('submitting a round', () => {
  it('writes the entry under the player\'s own id and says it landed', async () => {
    // The control. Every case below is about a failure being reported, and
    // all of them would pass against a build that reported on every submit.
    expect(await submitEntry('ABCD', 'pal', 'Brayden', ['RATES'], 1)).toBe(true);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].data).toMatchObject({ uid: 'pal', round: 1, words: ['RATES'], done: true });
    expect(h.errors).toEqual([]);
  });

  it('RETRIES ONCE, because a lost round is worth a second attempt', async () => {
    h.fail = 1;
    expect(await submitEntry('ABCD', 'pal', 'Brayden', ['RATES'], 1)).toBe(true);
    expect(h.writes, 'the retry did not happen').toHaveLength(1);
    expect(h.errors, 'a recovered submit was reported as a failure').toEqual([]);
  });

  it('REPORTS A ROUND THAT NEVER REACHED THE ROOM', async () => {
    /**
     * Sabotage: put the bare `setDoc` back and this fails — which is the
     * state in which a player's whole round could disappear with nothing
     * written down anywhere.
     */
    h.fail = 2;
    expect(await submitEntry('ABCD', 'pal', 'Brayden', ['RATES'], 1)).toBe(false);
    expect(h.errors, 'a lost round left no trace').toHaveLength(1);
    expect(h.errors[0].where).toBe('wh-entry');
    expect(h.errors[0].where.length, 'errorLog truncates `where` at 16').toBeLessThanOrEqual(16);
    expect(String(h.errors[0].error.message)).toContain('Missing or insufficient permissions.');
  });

  it('keeps the message fixed, so the throttle groups two of the same fault', async () => {
    // errorLog fingerprints the message. A room code or the words in there
    // would make every lost round its own fault document — and the words are
    // a child's typing, which does not belong in a log at all.
    h.fail = 2;
    await submitEntry('ABCD', 'pal', 'Brayden', ['RATES'], 1);
    h.fail = 2;
    await submitEntry('ZZZZ', 'pal', 'Brayden', ['SLATE', 'TEAL'], 2);
    expect(h.errors[1].error.message).toBe(h.errors[0].error.message);
    expect(h.errors[0].error.message).not.toMatch(/RATES|ABCD/);
  });

  it('never throws, because it is called from a timer nothing awaits', async () => {
    // The submit happens in the buzzer's setTimeout chain. An unguarded
    // rejection there is an unhandled one — which is exactly how two
    // permission faults reached the crash log from this screen before.
    h.fail = 2;
    await expect(submitEntry('ABCD', 'pal', 'Brayden', ['RATES'], 1)).resolves.toBe(false);
  });
});
