/**
 * golfSetupPhase.test.js — the host moves setup on to playing; nobody else.
 *
 * The rules (cardMemberOk, setup shape) let a non-host's setup write change
 * only their own cards' faceUp and their own setupFlips - a phase change in
 * it is refused, and the emulator case 'IN SETUP A PLAYER MAY TURN THEIR
 * OWN CARDS FACE UP' proves that. This is the client half: the two setup
 * transactions (the peek, and the auto-flip) write the phase only when the
 * writer is the host, and a host effect advances the phase once every seat
 * has peeked. Without the effect the last peek by a non-host would leave
 * the room in setup for ever, because the write that used to move it on is
 * now refused. Pinned to the source: it is wiring, and the whole screen
 * needs a live room to render.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const src = fs.readFileSync('src/pages/games/golf/GolfMultiplayerGame.jsx', 'utf8');

describe('who moves setup on to playing', () => {
  it('A NON-HOST NEVER WRITES THE PHASE from either setup transaction', () => {
    const writes = [...src.matchAll(/phase: allDone && (host|isHost) \? 'playing' : cur\.phase/g)];
    expect(writes, 'a setup write still sets the phase for whoever made the last peek').toHaveLength(2);
    expect(src, "the old unconditional phase write is back").not.toMatch(/phase: allDone \? 'playing' : 'setup'/);
  });

  it('THE HOST EFFECT ADVANCES IT once every seat has peeked', () => {
    const effect = /useEffect\(\(\) => \{\s*if \(!isHost \|\| gs\?\.phase !== 'setup'\) return;[\s\S]*?updateDoc\(roomRef, \{ 'gameState\.phase': 'playing' \}\)/;
    expect(src, 'no host effect advances setup -> playing').toMatch(effect);
    const body = effect.exec(src)[0];
    expect(body, 'the effect does not wait for every seat').toMatch(/every\(p => \(gs\.setupFlips\?\.\[p\.uid\] \|\| 0\) >= 2\)/);
  });
});
