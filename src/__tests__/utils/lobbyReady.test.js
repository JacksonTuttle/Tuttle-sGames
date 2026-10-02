/**
 * lobbyReady.test.js — the line under a lobby roster says who it is waiting on.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "Five Crowns, Golf the card game, and racing should all have the similar
 * look / ready-up system like how it is in Word Hunt."
 *
 * The SYSTEM was already there in all three: a `ready` map every member may
 * write their own entry into, and a host Start gated on it. What they had was
 * one sentence, identical in all three files — "Waiting for all players to
 * ready up..." — which is the same line whether you are waiting on one person
 * or five, and never says who.
 *
 * In a lobby of two that is unanswerable. The host can see somebody is not
 * ready and cannot tell whether to wait, chase them, or assume it is broken —
 * and the roster directly above the line already knows the answer.
 */
import { describe, it, expect } from 'vitest';
import { waitingOn, waitingLabel } from '../../utils/social/lobbyReady';

const p = (uid, name) => ({ uid, name });

describe('who the lobby is waiting on', () => {
  it('NAMES A SINGLE STRAGGLER, which is the whole point', () => {
    /**
     * The common case in a family's lobby, and the one the old sentence was
     * useless for. "Waiting on Brayden" is something a host can act on.
     *
     * Sabotage: drop the length-1 branch and this falls back to "1 of 2",
     * which is true and still does not say who.
     */
    const label = waitingLabel([p('a', 'Brayden Arnold'), p('b', 'Lillian J')], { b: true });
    expect(label).toMatch(/Brayden/);
    expect(label).toMatch(/ready up/);
  });

  it('COUNTS THEM WHEN THERE IS MORE THAN ONE', () => {
    // Naming four people would be longer than the box and would wrap on a
    // phone; a count is the readable form once it is not one.
    const label = waitingLabel([p('a', 'A'), p('b', 'B'), p('c', 'C')], { c: true });
    expect(label).toMatch(/2 of 3/);
  });

  it('SAYS NOTHING AT ALL WHEN EVERYBODY IS READY', () => {
    /**
     * Null rather than an empty string, so the caller renders no box. An empty
     * info box on a lobby that is ready to go is a gap where a message used to
     * be, and it reads as something having failed to load.
     */
    expect(waitingLabel([p('a', 'A'), p('b', 'B')], { a: true, b: true })).toBeNull();
    expect(waitingLabel([], {})).toBeNull();
  });

  it('TREATS A MISSING ENTRY AND AN EXPLICIT FALSE THE SAME', () => {
    // Both mean "not ready" to somebody looking at the screen, and the room
    // writes the key only when a player presses the button.
    expect(waitingOn([p('a', 'A'), p('b', 'B')], { a: false })).toHaveLength(2);
    expect(waitingOn([p('a', 'A')], { a: 'yes' }), 'a truthy non-true counted as ready')
      .toHaveLength(1);
  });

  it('keeps the roster order, so the line matches the list above it', () => {
    const left = waitingOn([p('a', 'A'), p('b', 'B'), p('c', 'C')], { b: true });
    expect(left.map(x => x.uid)).toEqual(['a', 'c']);
  });

  it('survives a player with no name', () => {
    // A roster row mid-load has a uid before it has a name, and a lobby that
    // printed "Waiting on undefined" would read as broken.
    expect(waitingLabel([p('a', undefined)], {})).not.toMatch(/undefined/);
  });
});

describe('the three lobbies all use it', () => {
  it('SO THE SENTENCE CANNOT DRIFT INTO THREE SLIGHTLY DIFFERENT ONES', async () => {
    /**
     * The ready VISUALS drifted exactly this way — Word Hunt grew a ring and a
     * dimmed face after a report, and the three screens sharing
     * LobbyPlayerList kept a caption nobody could read at arm's length. The
     * same copy living in three files is how that happens, so this reads the
     * three screens and fails if any of them goes back to writing its own.
     */
    const fs = await import('node:fs');
    const screens = [
      'src/pages/games/golf/GolfHostGame.jsx',
      'src/pages/games/fivecrowns/FiveCrownsHostGame.jsx',
      'src/pages/games/grandPrix/GrandPrixHostGame.jsx',
    ];
    for (const f of screens) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} does not use the shared waiting line`).toContain('waitingLabel(');
      expect(src, `${f} still writes its own waiting sentence`)
        .not.toMatch(/Waiting for all players to ready up/);
    }
  });
});
