/**
 * turtleTutorial.test.js — the walkthrough's one real hazard: going backwards.
 *
 * Everything else about a tutorial is copy. The thing that can actually be
 * WRONG is which step it thinks you are on, and there is exactly one way for
 * that to break: a claimed quest leaves the turtle document looking identical
 * to one that never left home — the quest is cleared, and `collectedAt` moved
 * the same way an ordinary collection moves it. A purely derived tutorial
 * therefore walks a player all the way to "bring him home" and then, the
 * instant they do, drops them back to "send him out".
 *
 * So the ordering is asserted as a SEQUENCE rather than step by step: the
 * whole first loop is played through in order and the steps are required never
 * to repeat a milestone already passed. A test that only checked each step in
 * isolation would pass against exactly the bug this file exists to catch.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import * as tut from '../../utils/turtle/turtleTutorial';

const HOUR = 3600000;
const at = (msSince) => ({ toMillis: () => Date.now() - msSince });

const hatched = (over = {}) => ({
  name: 'Shelly', fortune: 1, speed: 1, shell: 1, satchel: 1, quest: null,
  createdAt: at(HOUR), collectedAt: at(HOUR), ...over,
});

beforeEach(() => { window.localStorage.clear(); });

describe('what the document alone proves', () => {
  it('reads a fresh turtle as having done nothing', () => {
    expect(tut.derivedMilestone(hatched())).toBe(tut.TUT.NOTHING);
  });

  it('does not mistake the two hatching stamps for a collection', () => {
    // `createdAt` and `collectedAt` are written by the same call but are two
    // separate sentinels, and nothing promises they resolve to the identical
    // millisecond. Without the grace window every brand-new turtle would look
    // like one that had already been collected from.
    expect(tut.derivedMilestone(hatched({
      createdAt: at(HOUR), collectedAt: at(HOUR - 1200),
    }))).toBe(tut.TUT.NOTHING);
  });

  it('reads a real collection once the stamp has genuinely moved', () => {
    expect(tut.derivedMilestone(hatched({
      createdAt: at(HOUR), collectedAt: at(60000),
    }))).toBe(tut.TUT.COLLECTED);
  });

  it('reads a turtle who is out as having been sent', () => {
    expect(tut.derivedMilestone(hatched({
      quest: { tier: 'short', startedAt: at(600000), ms: 2 * HOUR },
    }))).toBe(tut.TUT.SENT);
  });

  it('reads any upgrade at all as the end of it', () => {
    expect(tut.derivedMilestone(hatched({ fortune: 2 }))).toBe(tut.TUT.UPGRADED);
    expect(tut.derivedMilestone(hatched({ satchel: 2 }))).toBe(tut.TUT.UPGRADED);
  });

  it('NEVER OVER-REPORTS, whatever it is handed', () => {
    // It decides what a player is told to do next, so under-reporting costs a
    // repeated hint and over-reporting skips a step they never did.
    expect(tut.derivedMilestone(null)).toBe(tut.TUT.NOTHING);
    expect(tut.derivedMilestone({})).toBe(tut.TUT.NOTHING);
    expect(tut.derivedMilestone(hatched({ createdAt: null, collectedAt: null })))
      .toBe(tut.TUT.NOTHING);
  });
});

describe('the local high-water mark', () => {
  it('remembers what it is told', () => {
    tut.recordMilestone('me', tut.TUT.SENT);
    expect(tut.storedMilestone('me')).toBe(tut.TUT.SENT);
  });

  it('REFUSES TO REWIND', () => {
    // The handlers that record these fire in whatever order the player taps,
    // and a late-arriving earlier milestone must not walk them backwards.
    tut.recordMilestone('me', tut.TUT.CLAIMED);
    tut.recordMilestone('me', tut.TUT.COLLECTED);
    expect(tut.storedMilestone('me')).toBe(tut.TUT.CLAIMED);
  });

  it('keeps players apart', () => {
    tut.recordMilestone('me', tut.TUT.CLAIMED);
    expect(tut.storedMilestone('someone-else')).toBe(tut.TUT.NOTHING);
  });

  it('reads nonsense as nothing recorded, rather than as a step', () => {
    window.localStorage.setItem('tt.tut.me', 'banana');
    expect(tut.storedMilestone('me')).toBe(tut.TUT.NOTHING);
  });

  it('takes the furthest of stored and derived, so a new phone loses nothing big', () => {
    // The derived floor is what carries across devices: an upgraded turtle is
    // finished with the walkthrough wherever he is opened.
    expect(tut.milestone('me', hatched({ fortune: 3 }))).toBe(tut.TUT.UPGRADED);
    // ...and the stored mark carries what the document cannot show.
    tut.recordMilestone('me', tut.TUT.CLAIMED);
    expect(tut.milestone('me', hatched())).toBe(tut.TUT.CLAIMED);
  });
});

describe('which step is showing', () => {
  it('starts on the satchel', () => {
    expect(tut.tutorialStep('me', hatched()).id).toBe('collect');
  });

  it('moves to the quest board once he has been collected from', () => {
    expect(tut.tutorialStep('me', hatched({
      createdAt: at(HOUR), collectedAt: at(60000),
    })).id).toBe('quest');
  });

  it('tells you to wait while he is genuinely away', () => {
    const out = hatched({ quest: { tier: 'short', startedAt: at(600000), ms: 2 * HOUR } });
    expect(tut.tutorialStep('me', out, { questDone: false }).id).toBe('waiting');
  });

  it('tells you to bring him home the moment he is due', () => {
    const out = hatched({ quest: { tier: 'short', startedAt: at(3 * HOUR), ms: 2 * HOUR } });
    expect(tut.tutorialStep('me', out, { questDone: true }).id).toBe('claim');
  });

  it('says nothing at all while he is captured', () => {
    // The capture screen takes over everything and explains itself. A coach
    // bar talking over it is the worst moment the tutorial could pick.
    const held = hatched({
      quest: { tier: 'short', startedAt: at(3 * HOUR), ms: 2 * HOUR, captured: true },
    });
    expect(tut.tutorialStep('me', held, { questDone: true })).toBeNull();
  });

  it('stops for good once he has been upgraded', () => {
    expect(tut.tutorialStep('me', hatched({ fortune: 2 }))).toBeNull();
  });

  it('stops for good when it is skipped', () => {
    // Skipping is finishing. A tutorial that comes back after the × is a
    // tutorial nobody trusts the × on.
    tut.skipTutorial('me');
    expect(tut.tutorialStep('me', hatched())).toBeNull();
  });

  it('says nothing when there is no turtle — the hatchery does that job', () => {
    expect(tut.tutorialStep('me', null)).toBeNull();
  });
});

describe('THE WHOLE FIRST LOOP, IN ORDER', () => {
  it('never sends a player back to a step they have already finished', () => {
    // The one that matters. Played as a sequence, because the bug this guards
    // against only appears BETWEEN two states that are each individually fine:
    // a claimed quest leaves the document identical to one never started.
    const uid = 'me';
    const seen = [];
    const show = (turtle, opts) => {
      const s = tut.tutorialStep(uid, turtle, opts);
      seen.push(s ? s.id : 'done');
      return s;
    };

    // 1. Fresh out of the egg.
    let turtle = hatched();
    show(turtle);

    // 2. He is collected from.
    tut.recordMilestone(uid, tut.TUT.COLLECTED);
    turtle = hatched({ createdAt: at(HOUR), collectedAt: at(1000) });
    show(turtle);

    // 3. Sent out, and still travelling.
    tut.recordMilestone(uid, tut.TUT.SENT);
    turtle = hatched({
      createdAt: at(HOUR), collectedAt: at(60000),
      quest: { tier: 'short', startedAt: at(60000), ms: 2 * HOUR },
    });
    show(turtle, { questDone: false });

    // 4. Home and due.
    turtle = { ...turtle, quest: { tier: 'short', startedAt: at(3 * HOUR), ms: 2 * HOUR } };
    show(turtle, { questDone: true });

    // 5. CLAIMED — and this is the trap. The quest is cleared and
    //    `collectedAt` has moved, which is byte for byte what a turtle who
    //    never left home looks like.
    tut.recordMilestone(uid, tut.TUT.CLAIMED);
    turtle = hatched({ createdAt: at(HOUR), collectedAt: at(500) });
    show(turtle);

    // 6. Upgraded, and finished.
    tut.recordMilestone(uid, tut.TUT.UPGRADED);
    turtle = hatched({ createdAt: at(HOUR), collectedAt: at(500), fortune: 2 });
    show(turtle);

    expect(seen).toEqual(['collect', 'quest', 'waiting', 'claim', 'upgrade', 'done']);
  });

  it('holds the upgrade step even with localStorage wiped mid-loop', () => {
    // A new device half way through. The derived floor cannot know a quest was
    // claimed, so it falls back a step rather than skipping ahead — the safe
    // direction, and worth pinning so nobody "fixes" it into the other one.
    const turtle = hatched({ createdAt: at(HOUR), collectedAt: at(500) });
    tut.recordMilestone('me', tut.TUT.CLAIMED);
    expect(tut.tutorialStep('me', turtle).id).toBe('upgrade');
    window.localStorage.clear();
    expect(tut.tutorialStep('me', turtle).id).toBe('quest');
  });

  it('names a tab and a target for every step that asks for a tap', () => {
    for (const s of Object.values(tut.TUT_STEPS)) {
      expect(s.tab, `${s.id} has no tab`).toBeTruthy();
      expect(s.title.length, `${s.id} has no title`).toBeGreaterThan(0);
      expect(s.n).toBeLessThanOrEqual(tut.TUT_TOTAL);
      // Only the waiting step has nothing to point at, because there is
      // nothing to tap.
      if (s.id !== 'waiting') expect(s.target, `${s.id} points at nothing`).toBeTruthy();
    }
  });
});
