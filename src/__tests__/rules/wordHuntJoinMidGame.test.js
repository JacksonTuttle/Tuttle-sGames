/**
 * wordHuntJoinMidGame.test.js — mom joins the room between rounds, through
 * the real join path, against the real rules.
 *
 * ── THE REQUEST, WALKED END TO END ──────────────────────────────────────────
 *
 * "Can you make it so that during mid game, like after a round of Word Hunt,
 * you are able to invite more people to the game like how it is at the start?
 * Because if I am playing a round with my gf and my mom also wants to play, we
 * don't want to have to close the room and reopen a new game just to invite my
 * mom."
 *
 * ── WHY THIS IS NOT COVERED BY THE UNIT TESTS ───────────────────────────────
 *
 * The feature is three separate pieces and each has its own test: `status`
 * going back to 'waiting' on the reveal (inviteMidGame.test.js), the roster
 * clause admitting a join while the phase is `reveal` (firestoreRules.test.js),
 * and the button being on the screen.
 *
 * All three can pass while the thing the owner asked for still does not work,
 * because the join runs through SHARED code that neither of them exercises:
 * joinRoomByCode reads `status`, refuses anything that is not 'waiting', and
 * only then writes the roster the rules have to admit. This walks that path
 * with two real clients, each on its own module registry with its own
 * credentials, and checks the one thing the owner would check — mom is in the
 * room.
 *
 * It also pins the half that must stay shut: a round actually in progress
 * still answers "this game is already in progress", because somebody dropped
 * into a ninety-second round has no board, no words and no way to catch up.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import fs from 'fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc } from 'firebase/firestore';

let env;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8089 },
  });
});
afterAll(async () => { if (env) await env.cleanup(); });
beforeEach(async () => { if (env) await env.clearFirestore(); });

/**
 * One player's copy of the app: their own Firestore credentials behind the
 * `db` the store imports. A fresh module registry each time, because the
 * store captures `db` at import and two players need two.
 */
async function clientFor(uid, name) {
  vi.resetModules();
  const fdb = env.authenticatedContext(uid, { email: `${uid}@x.com`, email_verified: true }).firestore();
  vi.doMock('../../firebase', () => ({
    db: fdb, app: {},
    auth: { currentUser: { uid, displayName: name, email: `${uid}@x.com`, isAnonymous: false } },
  }));
  return {
    store: await import('../../pages/games/wordHunt/utils/wordHuntRoomStore'),
    join: await import('../../utils/social/joinRoom'),
  };
}

const readRoom = async (code) => {
  let out;
  await env.withSecurityRulesDisabled(async (ctx) => {
    out = (await getDoc(doc(ctx.firestore(), 'wordHuntRooms', code))).data();
  });
  return out;
};

const joinAs = (client, uid, name, code) => client.join.joinRoomByCode({
  roomCollection: 'wordHuntRooms', gameRoute: '/word-hunt/friends', code,
  user: { uid }, displayName: name,
});

describe('a third player arriving after a round', () => {
  it('IS LET IN ON THE REVEAL AND REFUSED MID-ROUND', async () => {
    const host = await clientFor('host', 'Jackson');
    const code = await host.store.createRoom('host', 'Jackson');

    const gf = await clientFor('gf', 'Zoe');
    await joinAs(gf, 'gf', 'Zoe', code);

    // Round one deals. The room shuts.
    await host.store.beginRound(code);
    const mom = await clientFor('mom', 'Mum');
    let refusal = null;
    try { await joinAs(mom, 'mom', 'Mum', code); } catch (e) { refusal = e.message; }
    expect(refusal, 'somebody was dropped into a live round').toMatch(/already in progress/i);
    expect((await readRoom(code)).players.map(p => p.uid)).toEqual(['host', 'gf']);

    // The round ends and the reveal opens. NOW she gets in — and lands on the
    // room's own route, not an error.
    await host.store.revealRoom(code, ['host', 'gf']);
    const route = await joinAs(mom, 'mom', 'Mum', code);
    expect(route).toBe(`/word-hunt/friends/lobby/${code}`);

    const room = await readRoom(code);
    expect(room.players.map(p => p.uid), 'mom is not in the room').toEqual(['host', 'gf', 'mom']);
    // And she is on the roster the next round's gate reads, so the host waits
    // for her to ready up rather than dealing without her.
    expect(room.ready?.mom).toBeUndefined();
  });

  it('AND THE ROOM SHUTS AGAIN WHEN THE NEXT ROUND DEALS', async () => {
    // Otherwise the door opens once and never closes, and the next person to
    // tap an old invite lands in the middle of a live round.
    const host = await clientFor('host', 'Jackson');
    const code = await host.store.createRoom('host', 'Jackson');
    await host.store.beginRound(code);
    await host.store.revealRoom(code, ['host']);
    await host.store.nextRound(code, 1);

    const mom = await clientFor('mom', 'Mum');
    let refusal = null;
    try { await joinAs(mom, 'mom', 'Mum', code); } catch (e) { refusal = e.message; }
    expect(refusal, 'the room stayed open into the next round').toMatch(/already in progress/i);
  });
});
