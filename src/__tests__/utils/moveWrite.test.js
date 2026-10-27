/**
 * moveWrite.test.js — a move the database refused is reported and SHOWN.
 *
 * ── THE REPORT THIS COMES FROM ──────────────────────────────────────────────
 *
 * "Missing or insufficient permissions." — `where: promise`, route
 * `/golf/game/:id`, build 2.141.0.0, once, 04:15 UTC. That is the whole of
 * what the log could say. The stack was seven frames of Firebase's own RPC
 * code, ending at the line that CONSTRUCTS a FirestoreError, with not one
 * frame of this app in it: the rejection had crossed an async boundary with
 * nothing holding it, so `where` was the anonymous 'promise' bucket and the
 * route was the only clue.
 *
 * It got there because every move handler on both card screens was
 *
 *     const handleDrawDeck = useCallback(async () => { ... await updateDoc(...) })
 *
 * hung off an onClick. React calls it, takes the promise back and drops it, so
 * a refusal goes to `window.onunhandledrejection`. The player, meanwhile, was
 * told NOTHING: they tapped a card, the card did not move, and the screen
 * carried on as though they had not tapped — the same hole PayoutRefused
 * closed in the casino, on the other screen where several people are waiting.
 *
 * ── AND THE REFUSAL ITSELF IS NOT A BUG ─────────────────────────────────────
 *
 * The rules let a non-host write `gameState` only while `currentPlayerUid` is
 * them, measured against the document as the SERVER holds it. A player stalls,
 * the host's AFK timer gives their seat to the AI, the AI's turn commits and
 * the turn moves on — all before their phone has heard any of it. They tap.
 * `isMyTurn` is true on their screen and false in the database. That race
 * cannot be prevented from the losing side of it; what these cases pin is that
 * its outcome is legible rather than silent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';

const h = vi.hoisted(() => ({ errors: [] }));
vi.mock('../../utils/errorLog', () => ({
  logClientError: (arg) => { h.errors.push(arg); return Promise.resolve(true); },
}));

const { sendMove, REFUSED_MSG, DROPPED_MSG } = await import('../../utils/social/moveWrite');

const refusal = () => Object.assign(
  new Error('Missing or insufficient permissions.'), { code: 'permission-denied' },
);
const lastError = () => h.errors[h.errors.length - 1];
const message = () => String(lastError()?.error?.message || '');

beforeEach(() => { h.errors.length = 0; });

describe('a move that lands', () => {
  it('reports nothing and says nothing', async () => {
    // The control. Every case below is about something appearing, and all of
    // them would pass against a build that reported on EVERY move.
    const onFail = vi.fn();
    const ok = await sendMove({
      game: 'golf', action: 'swap a card', write: () => Promise.resolve(), onFail,
    });
    expect(ok).toBe(true);
    expect(h.errors, 'a successful move wrote a fault line').toHaveLength(0);
    expect(onFail, 'a successful move showed the player an error').not.toHaveBeenCalled();
  });
});

describe('a move the rules refused', () => {
  it('IS WRITTEN DOWN, instead of reaching the window unhandled', async () => {
    const ok = await sendMove({
      game: 'golf', action: 'draw from the deck', write: () => Promise.reject(refusal()),
    });
    expect(ok).toBe(false);
    expect(h.errors, 'the refusal vanished — which is the fault this file is for')
      .toHaveLength(1);
  });

  it('NAMES THE GAME AND THE TAP, which the reported line could not', async () => {
    /**
     * The whole diagnostic value. "Missing or insufficient permissions." on
     * `/golf/game/:id` is four handlers wide; "golf take the discard refused"
     * is one of them.
     *
     * Sabotage: drop `action` from the message and this fails.
     */
    await sendMove({
      game: 'golf', action: 'take the discard', write: () => Promise.reject(refusal()),
    });
    expect(message()).toContain('golf');
    expect(message()).toContain('take the discard');
    expect(message(), 'the word that says the rules decided it').toContain('refused');
  });

  it('keeps the underlying message, not just a label of our own', async () => {
    await sendMove({ game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()) });
    expect(message(), 'a refusal and a dead connection would read identically')
      .toContain('Missing or insufficient permissions.');
  });

  it('files it under a boundary that names the screen', async () => {
    await sendMove({ game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()) });
    // Sixteen characters is errorLog's ceiling for this field, and the rules
    // enforce it on the document — a longer label is silently cut and stops
    // matching anything anybody searches for. 'card-move' is nine.
    expect(lastError().where, 'still the anonymous bucket the fault arrived in')
      .toBe('card-move');
  });

  it('TELLS THE PLAYER THE GAME MOVED ON, not to check their connection', async () => {
    /**
     * The two failures need different sentences, because one of them is fixed
     * by waiting a second and the other by a better signal. Telling somebody
     * whose turn had passed to check their connection sends them to reset a
     * router over a race they lost fairly.
     */
    const onFail = vi.fn();
    await sendMove({
      game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()), onFail,
    });
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail.mock.calls[0][0]).toBe(REFUSED_MSG);
    expect(onFail.mock.calls[0][1], 'the caller cannot tell which failure it was').toBe(true);
    expect(REFUSED_MSG).toMatch(/already moved on/i);
    expect(REFUSED_MSG, 'blamed the connection for a refusal').not.toMatch(/connection/i);
  });

  it('never throws, because nothing awaiting these would catch it', async () => {
    await expect(sendMove({
      game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()),
    })).resolves.toBe(false);
  });

  it('WRITES THE LINE BEFORE IT PAINTS THE TOAST', async () => {
    /**
     * Ordering, not resilience — commitWithRetry already guards this whole
     * callback, so a toast that throws cannot take the process down either
     * way. What it CAN take down is the report: a build that painted first
     * would lose the only durable record of the refusal to a render error,
     * on the one path whose entire purpose is leaving a record.
     *
     * Sabotage: move the onFail call above logClientError and this reads 0.
     */
    const boom = () => { throw new Error('the toast blew up'); };
    await expect(sendMove({
      game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()), onFail: boom,
    })).resolves.toBe(false);
    expect(h.errors, 'the log line went down with the toast').toHaveLength(1);
  });
});

describe('a move that simply never landed', () => {
  it('SAYS CONNECTION, and says it was a failure rather than a refusal', async () => {
    // Sabotage: make both paths share one sentence and this fails — and the
    // player on a bad connection is told their turn had passed, which it had
    // not.
    const onFail = vi.fn();
    const ok = await sendMove({
      game: 'fivecrowns', action: 'discard a card',
      write: () => Promise.reject(new Error('unavailable')), onFail,
    });
    expect(ok).toBe(false);
    expect(onFail.mock.calls[0][0]).toBe(DROPPED_MSG);
    expect(onFail.mock.calls[0][1]).toBe(false);
    expect(DROPPED_MSG).toMatch(/connection/i);
    expect(message(), 'a lost packet was reported as the rules refusing it')
      .toMatch(/fivecrowns discard a card failed/);
  });

  it('is retried first, so a dropped packet costs nothing at all', async () => {
    // commitWithRetry's realistic failure — a phone that dropped a packet in a
    // lift. A move that recovered on the second attempt must leave no trace.
    const write = vi.fn()
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(undefined);
    const onFail = vi.fn();
    expect(await sendMove({ game: 'golf', action: 'swap a card', write, onFail })).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    expect(h.errors, 'a failure that fixed itself was reported').toHaveLength(0);
    expect(onFail).not.toHaveBeenCalled();
  });
});

describe('the message stays groupable', () => {
  it('is IDENTICAL for two refusals of the same tap', async () => {
    // errorLog groups on a fingerprint of the message. A room code, a card or
    // a uid in here would make every refused tap its own fault document — the
    // flood errorLog's own header calls worse than having no logger at all.
    await sendMove({ game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()) });
    const first = message();
    await sendMove({ game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()) });
    expect(message()).toBe(first);
  });

  it('and different for a different tap, so the log can tell them apart', async () => {
    await sendMove({ game: 'golf', action: 'swap a card', write: () => Promise.reject(refusal()) });
    const swap = message();
    await sendMove({ game: 'golf', action: 'discard the held card', write: () => Promise.reject(refusal()) });
    expect(message()).not.toBe(swap);
  });
});

/**
 * ── AND THE SCREENS ACTUALLY USE IT ─────────────────────────────────────────
 *
 * A wiring check in the shape commitTurn.test.js already uses, and the reason
 * is the same: the helper being right is worth nothing while the handlers that
 * produced the fault still call updateDoc bare. This is also the guard against
 * the regression, because the next move handler somebody adds will be copied
 * from the one above it.
 */
describe('every move handler on both card screens sends its write through it', () => {
  /**
   * ── HOW THIS IS SCOPED, AND WHY THE FIRST VERSION WAS WORTHLESS ───────────
   *
   * The first attempt scanned the whole file for `updateDoc(roomRef` and
   * accepted a write as handled if a `.catch(` appeared anywhere in the next
   * 400 characters. Three sabotages walked straight through it:
   *
   *   - every move handler reverted to a bare write, with `commitMove` left
   *     defined and called by nothing: GREEN, because the regex matched the
   *     helper's own definition;
   *   - handleSwapCard reverted to `.catch(() => {})`: GREEN, and that form is
   *     strictly WORSE than the reported fault — it is silent, where a bare
   *     `await` at least reached window.onunhandledrejection and produced the
   *     log line this change came from;
   *   - a bare write with an unrelated `.catch(` on the next statement: GREEN.
   *
   * So it is per handler now, by name. Each one has to exist (a rename fails
   * loudly instead of silently dropping its coverage), each write inside it
   * has to be the argument of commitMove, and a handler may not contain a
   * `.catch(` at all — a move is not a droppable write, and the presence
   * heartbeat and the leave writes, which are, live outside these bodies.
   *
   * What a scan still cannot see is whether anything reaches the SCREEN. That
   * is refusedMove.test.jsx, which drives the real golf component and looks at
   * the toast and the card reveal; this is the regression guard for the four
   * handlers that test does not tap.
   */
  const MOVE_HANDLERS = {
    'src/pages/games/golf/GolfMultiplayerGame.jsx': [
      'runSetupAutoFlip', 'handleRematch', 'handleSetupFlip', 'handleDrawDeck',
      'handleTakeDiscard', 'handleSwapCard', 'handleDiscardHeld', 'handleNextRound',
    ],
    'src/pages/games/fivecrowns/FiveCrownsMultiplayerGame.jsx': [
      'handleRematch', 'handleDrawDeck', 'handleTakeDiscard', 'handleDiscardCard',
      'handleNextRound',
    ],
  };

  /** One handler's body: from its declaration to the next thing declared at
   *  the component's own indentation. Everything inside a useCallback is
   *  indented further, so two spaces is the boundary. */
  function bodyOf(src, name) {
    const start = src.indexOf(`const ${name} = useCallback(`);
    if (start < 0) return null;
    const after = src.slice(start);
    const end = after.slice(1).search(/\n {2}(?:const |function |useEffect\(|\/\/ |\/\*\*|return )/);
    return end < 0 ? after : after.slice(0, end + 1);
  }

  it('declares every handler this is meant to cover', () => {
    // The guard on the list itself. A renamed handler would otherwise lose its
    // coverage without anything going red.
    for (const [f, names] of Object.entries(MOVE_HANDLERS)) {
      const src = fs.readFileSync(f, 'utf8');
      for (const name of names) {
        expect(bodyOf(src, name), `${f} no longer declares ${name} — rename it `
          + 'in MOVE_HANDLERS or this handler is being checked by nothing').toBeTruthy();
      }
    }
  });

  it('SENDS EVERY ONE OF THEIR WRITES THROUGH commitMove', () => {
    /**
     * Sabotage: unwrap any single write in any of these handlers and this
     * names the file, the handler and the line.
     */
    for (const [f, names] of Object.entries(MOVE_HANDLERS)) {
      const src = fs.readFileSync(f, 'utf8');
      for (const name of names) {
        const body = bodyOf(src, name);
        const at = src.indexOf(body);
        const writes = [...body.matchAll(/updateDoc\(roomRef|runTransaction\(db/g)];
        expect(writes.length, `${f} ${name} writes to the room nowhere — has the `
          + 'handler moved, or is MOVE_HANDLERS stale?').toBeGreaterThan(0);
        for (const w of writes) {
          const line = src.slice(0, at + w.index).split('\n').length;
          expect(body.slice(Math.max(0, w.index - 80), w.index),
            `${f}:${line} (${name}) writes to the room outside commitMove — a `
            + 'refusal will reach window.onunhandledrejection with no frame of '
            + 'this app in it, and the player will be told nothing')
            .toContain('commitMove(');
        }
      }
    }
  });

  it('AND SWALLOWS NOTHING, which is the worse way to "fix" this', () => {
    /**
     * `.catch(() => {})` on a move passes any "is it handled" test and is
     * worse than the fault: no log line, no toast, no way to tell a refusal
     * from a lost packet. The writes that genuinely may be dropped — the
     * presence heartbeat, the host takeover, the leave and cancel writes —
     * are all outside these handler bodies and keep their catch.
     */
    for (const [f, names] of Object.entries(MOVE_HANDLERS)) {
      const src = fs.readFileSync(f, 'utf8');
      for (const name of names) {
        expect(bodyOf(src, name), `${f} ${name} swallows its own failure`)
          .not.toContain('.catch(');
      }
    }
  });

  it('and both screens tell the player, not just the log', () => {
    // commitMove's own wiring: sendMove with an onFail that reaches the
    // screen. The two games share one helper, so one of these drifting from
    // the other is the realistic regression.
    for (const f of Object.keys(MOVE_HANDLERS)) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} does not use sendMove`).toContain("from '../../../utils/social/moveWrite'");
      expect(src, `${f} reports the refusal and never says anything on screen`)
        .toMatch(/const commitMove = useCallback\(\(action, write\) => sendMove\(\{[\s\S]{0,200}onFail:[\s\S]{0,80}setToast/);
    }
  });
});
