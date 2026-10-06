/**
 * lateEntryHold.test.js — a straggler's words are not left out of the reveal
 * because their "I'm here" happened to land before their entry did.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "At times when a person joins another person's lobby and they are going
 * through the words, on one person's screen it will go through them and on
 * another it will say tallying with words. But then it will jump to the end
 * only showing as if that person played by themselves and not with another
 * person."
 *
 * ── THE COIN TOSS ───────────────────────────────────────────────────────────
 *
 * The host opens the reveal SUBMIT_GRACE_MS (6s) after its OWN buzzer, naming
 * the entries it has by then. A phone whose ninety seconds ran later than the
 * host's writes its entry into a reveal that was named without it, and the
 * host adopts it — but only while the reveal is still on step 0.
 *
 * That phone sends TWO writes at almost the same instant: its entry, and its
 * `revealSeen`. revealSeen is what lifts the hold on step 0.
 *
 *   entry first     → the host adopts it, everybody sees both players
 *   revealSeen first → the hold lifts, the host advances to step 1, and the
 *                      entry arriving a beat later is never adopted
 *
 * Nothing decided that ordering, which is the whole of "at times". Losing it
 * builds the reveal from the host's entry alone: the host appears to have
 * played solo AND to have won, and the straggler's words are in none of it.
 *
 * The fix makes the ordering a rule instead of a race — an un-adopted late
 * entry holds step 0 exactly as a phone that has not arrived does, on the same
 * clock and the same REVEAL_HOLD_MS bound.
 */
import { describe, it, expect } from 'vitest';
import {
  revealHold, revealMissing, lateRevealUids, revealEntries, buildReveal,
  REVEAL_HOLD_MS,
} from '../../../pages/games/wordHunt/utils/wordHuntRoom';

const HOST = 'host';
const PAL = 'pal';
const PLAYERS = [{ uid: HOST, name: 'Jackson' }, { uid: PAL, name: 'Brayden' }];
const LOADED = { [HOST]: true, [PAL]: true };
const NOW = 1_800_000_000_000;
/** The reveal opened two seconds ago: inside REVEAL_HOLD_MS either way. */
const ENDED = NOW - 2000;

const entry = (uid, words) => ({ uid, name: uid, round: 1, words, done: true });

describe('the hold on the first step', () => {
  it('HOLDS FOR A LATE ENTRY EVEN WHEN EVERY PHONE HAS ALREADY ARRIVED', () => {
    /**
     * The case that was a coin toss. Both phones have marked revealSeen — so
     * the old hold was zero and the host advanced — while the straggler's
     * entry is sitting there un-adopted.
     *
     * Sabotage: drop `late` from revealHold and this returns 0, which is the
     * bug: the host walks off step 0 and the entry is never counted.
     */
    const revealUids = [HOST];
    const entries = [entry(HOST, ['RATES']), entry(PAL, ['SLATE'])];
    const late = lateRevealUids(entries, revealUids);
    expect(late, 'the straggler was not spotted as late').toEqual([PAL]);

    const { hold, missing } = revealHold({
      players: PLAYERS, loaded: LOADED,
      revealSeen: { [HOST]: true, [PAL]: true },     // everybody is here
      endedAt: ENDED, now: NOW, late,
    });
    expect(missing, 'nobody is missing — the old hold had nothing to wait on').toEqual([]);
    expect(hold, 'the host advanced off step 0 with an entry still to adopt')
      .toBeGreaterThan(0);
  });

  it('STOPS HOLDING THE MOMENT THE ENTRY IS ADOPTED', () => {
    // The other half: the hold is for a thing to be done, not a delay. Once
    // revealUids names them there is nothing late and the reveal moves.
    const revealUids = [HOST, PAL];
    const entries = [entry(HOST, ['RATES']), entry(PAL, ['SLATE'])];
    expect(lateRevealUids(entries, revealUids)).toEqual([]);
    const { hold } = revealHold({
      players: PLAYERS, loaded: LOADED, revealSeen: { [HOST]: true, [PAL]: true },
      endedAt: ENDED, now: NOW, late: [],
    });
    expect(hold, 'the reveal sat still with nothing left to wait for').toBe(0);
  });

  it('IS STILL BOUNDED, so an entry that never adopts cannot hang the room', () => {
    /**
     * The bound matters more here than for a missing phone: this hold waits on
     * a WRITE, and a write that is being refused would otherwise stop the
     * reveal for everybody forever. Same clock, same REVEAL_HOLD_MS.
     */
    const { hold } = revealHold({
      players: PLAYERS, loaded: LOADED, revealSeen: { [HOST]: true, [PAL]: true },
      endedAt: NOW - REVEAL_HOLD_MS - 1, now: NOW, late: [PAL],
    });
    expect(hold, 'a late entry held the reveal past its bound').toBe(0);
  });

  it('still holds for a phone that has not reached the reveal, as it always did', () => {
    // The behaviour this is added to, unchanged: the barrier that stops the
    // host marching while somebody is still arriving.
    const { hold, missing } = revealHold({
      players: PLAYERS, loaded: LOADED, revealSeen: { [HOST]: true },
      endedAt: ENDED, now: NOW, late: [],
    });
    expect(missing).toEqual([PAL]);
    expect(hold).toBeGreaterThan(0);
  });

  it('and a room with no late list behaves exactly as before', () => {
    // revealHold is called from one place, but the argument is optional and
    // an undefined `late` must not read as "something to wait for".
    expect(revealHold({
      players: PLAYERS, loaded: LOADED, revealSeen: { [HOST]: true, [PAL]: true },
      endedAt: ENDED, now: NOW,
    }).hold).toBe(0);
    expect(revealMissing({ players: PLAYERS, loaded: LOADED, revealSeen: { [HOST]: true } }))
      .toEqual([PAL]);
  });
});

describe('what losing that race actually did to the screen', () => {
  it('BUILT THE REVEAL AS IF THE HOST HAD PLAYED ALONE, and crowned them', () => {
    /**
     * Not an assertion about the fix — an assertion about the cost, so the
     * hold above is never traded away as a nicety. With the straggler
     * un-adopted the reveal is built from one entry: their words appear
     * nowhere, every shared word reads as the host's alone, and the winner
     * card names the host whatever the real scores were.
     *
     * "I obviously lost but it shows I won" is the same fault reported from
     * the other side of the room.
     */
    const entries = [entry(HOST, ['RATES']), entry(PAL, ['SLATES', 'RATES'])];
    const lost = buildReveal(revealEntries(entries, [HOST]));
    const won = buildReveal(revealEntries(entries, [HOST, PAL]));

    const winnerOf = (steps) => steps.find(s => s.kind === 'winner');
    expect(winnerOf(lost).uid, 'the host was not crowned by the broken reveal').toBe(HOST);
    expect(winnerOf(won).uid, 'the real winner is the one who scored more').toBe(PAL);

    const named = (steps) => steps.filter(s => s.kind === 'player').map(s => s.uid);
    expect(named(lost), 'the broken reveal is one player, playing alone').toEqual([HOST]);
    expect(named(won).sort()).toEqual([HOST, PAL].sort());
  });
});
