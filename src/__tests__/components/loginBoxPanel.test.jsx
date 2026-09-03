/**
 * loginBoxPanel.test.jsx — the thank-you ladders, on screen.
 *
 * "I feel like it needs to be SHOWN like log on 7 days for a mythic box."
 *
 * That sentence is the whole feature request, and it is about the SCREEN, not
 * the arithmetic — loginBoxes.test.js already covers the arithmetic without a
 * database. What can go wrong here is different in kind:
 *
 *   · the target is never stated, so the box arrives out of nowhere on the
 *     seventh day and the six days before it were not a promise, just days;
 *   · a claimable box hides behind the fold, which is the exact failure
 *     challengeSummary was written to prevent for the day's three;
 *   · crediting a day loops — the write lands on the document the card is
 *     watching, so it comes straight back and asks to be written again.
 *
 * The last one is why the credit is latched, and it is the one that would not
 * look like a bug: nothing on screen changes, the app just fires a write that
 * the 20-hour cooldown refuses, over and over, filling the error log.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';

const h = vi.hoisted(() => ({
  /** The user document the card is watching. */
  user: {},
  /** Every updateDoc the card sent, in order. */
  writes: [],
  opened: [],
  /** Set by the onSnapshot mock: deliver a new version of the document. */
  push: () => {},
  /** Whether the FIRST snapshot carries an unconfirmed local write. */
  pending: false,
  /** When true the listener never fires — the document has not arrived yet. */
  silent: false,
  /** The document as the SERVER holds it, when it differs from the snapshot. */
  server: null,
}));

vi.mock('../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  // The callback is KEPT, so a test can push a new snapshot the way Firestore
  // does after a write lands. Setting h.user and awaiting a microtask does not
  // re-render anything — which is how the loop test below came to pass with
  // the latch it exists to check deleted.
  onSnapshot: (_r, next) => {
    // `metadata.hasPendingWrites` is part of a real snapshot and the card now
    // reads it — a snapshot carrying the client's own unconfirmed write must
    // not move the ladders. Defaults to false so existing tests describe
    // server-confirmed data, which is what they always meant.
    h.push = (d, pending = false) => {
      h.user = d;
      next({ exists: () => true, data: () => d, metadata: { hasPendingWrites: pending } });
    };
    // `silent` models the real first moments of every app open: the listener is
    // registered and nothing has come back yet. That window is where the card
    // used to print "0 days logged".
    if (!h.silent) h.push(h.user, h.pending);
    return () => {};
  },
  updateDoc: async (_r, data) => { h.writes.push(data); },
  // The SERVER's copy, which creditLoginDay now reads before deciding. Defaults
  // to whatever the listener last delivered, so tests that do not care about
  // staleness behave exactly as they did.
  getDoc: async () => ({ exists: () => true, data: () => (h.server ?? h.user) }),
  increment: (n) => ({ __inc: n }),
  serverTimestamp: () => ({ __server: true }),
}));
vi.mock('../../components/ItemPreview', () => ({ default: () => <div /> }));
vi.mock('../../components/LootBoxOpener', () => ({
  default: ({ tier }) => <div data-testid="opener">{tier.id}</div>,
}));
vi.mock('../../utils/economy/lootBox', async (io) => {
  const real = await io();
  return {
    ...real,
    openLootBox: async (_uid, box) => { h.opened.push(box.id); return { kind: 'coins', coins: 1, item: null }; },
  };
});
vi.mock('../../utils/daily/challengeAdmin', async (io) => ({
  ...(await io()),
  fetchChallengeEdits: async () => ({}),
  resolveDayChallenges: async () => ({
    uncommon: { id: 'u1', text: 'Easy one', target: 1, metric: 'anyGame' },
    rare: { id: 'r1', text: 'Medium one', target: 1, metric: 'anyGame' },
    legendary: { id: 'l1', text: 'Hard one', target: 1, metric: 'anyGame' },
  }),
}));

// Loaded before any fake clock, for the reason spelled out in
// challengeClaimStampede.test.jsx: a dynamic import never resolves once vitest
// has installed fake timers, and the card fetches the loot table that way.
await import('../../utils/economy/lootBox');
const { default: DailyChallenges } = await import('../../components/DailyChallenges');

const text = () => document.body.textContent;
const rows = () => [...document.querySelectorAll('.dc-thanks-row')];
const rowFor = (label) => rows().find(r => r.textContent.includes(label));

/** Yesterday, far enough back that a day is due. */
const longAgo = { toMillis: () => Date.now() - 48 * 3600 * 1000 };
/** A moment ago, so no day is due. */
const justNow = { toMillis: () => Date.now() };

/**
 * Render the card with a chosen user document.
 *
 * `folded` writes Collapsible's own localStorage key rather than clicking the
 * header, and that is not a shortcut — clicking TOGGLES, and Collapsible
 * remembers the state across renders. A test that folded by clicking left the
 * card folded for the next test, which then rendered shut and was UNFOLDED by
 * its own click; the summary it was asserting on had gone. Setting the state
 * explicitly makes each test say what it means.
 */
const show = async (user, { folded = false, pending = false, silent = false } = {}) => {
  localStorage.setItem('tg.panel.challenges', folded ? '0' : '1');
  h.pending = pending;
  h.silent = silent;
  h.user = user;
  render(<DailyChallenges />);
  // The day's three arrive through two chained awaits (fetchChallengeEdits →
  // resolveDayChallenges), and the folded summary is null until they land — so
  // a test that folds the card too early reads "no summary" and cannot tell
  // that from "nothing to claim".
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
};

beforeEach(() => {
  h.writes = [];
  h.opened = [];
  h.pending = false;
  h.silent = false;
  h.server = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('what the card says about the thank-you boxes', () => {
  it('STATES THE TARGET BEFORE IT IS EARNED', async () => {
    /**
     * The request itself. On day five the mythic box is two days away, and both
     * of those numbers have to be readable — a bar with no target on it is a
     * bar, not a promise.
     */
    await show({ lifeDays: 5, lifeDayAt: justNow, mythicDaysThrough: 0, eternalDaysThrough: 0 });
    const row = rowFor('Mythic Loot Box');
    expect(row, 'the mythic ladder is not on screen at all').toBeTruthy();
    expect(row.textContent).toContain('Log on 7 days for a Mythic Loot Box');
    expect(row.textContent, 'the progress is not stated').toContain('5 / 7 days');
    expect(row.textContent, 'how far off it is, is not stated').toContain('2 days');
  });

  it('shows the eternal ladder too, on its own count', async () => {
    await show({ lifeDays: 5, lifeDayAt: justNow, mythicDaysThrough: 0, eternalDaysThrough: 0 });
    const row = rowFor('Eternal Loot Box');
    // "an Eternal", not "a Eternal" — the article is computed from the label
    // rather than hard-coded, and the wrong one shipped on the first draft.
    expect(row.textContent).toContain('Log on 21 days for an Eternal Loot Box');
    expect(row.textContent).toContain('16 days');
  });

  it('says how many days have been logged, in words that read on day one', async () => {
    await show({ lifeDays: 1, lifeDayAt: justNow });
    expect(text(), 'a plural on the first day').toContain('1 day logged');
  });

  it('DRAWS THE BAR AT THE FRACTION IT CLAIMS', async () => {
    /**
     * jsdom has no layout engine, so this cannot ask how wide the bar LOOKS —
     * only what width it was told to be. That is still worth pinning: the bar
     * and the "5 / 7 days" beside it come from different expressions, and the
     * failure where they disagree is a bar that says one thing while the
     * numbers say another.
     */
    await show({ lifeDays: 5, lifeDayAt: justNow });
    const fill = rowFor('Mythic Loot Box').querySelector('.dc-fill-thanks');
    expect(fill.style.width).toBe(`${Math.round(100 * 5 / 7)}%`);
  });
});

describe('claiming from the card', () => {
  it('OFFERS A CLAIM ON THE SEVENTH DAY AND NOT BEFORE', async () => {
    await show({ lifeDays: 6, lifeDayAt: justNow });
    // The slot always holds a button so the rows stay aligned; on day six it
    // is the disabled countdown, NOT a live Claim. Asserting on `disabled`
    // rather than on the absence of the element is what keeps this honest.
    const six = rowFor('Mythic Loot Box').querySelector('.dc-claim');
    expect(six.disabled, 'the claim button is live on day six').toBe(true);
    expect(six.textContent).toBe('1 day');

    document.body.innerHTML = '';
    await show({ lifeDays: 7, lifeDayAt: justNow });
    const seven = rowFor('Mythic Loot Box').querySelector('.dc-claim');
    expect(seven.disabled).toBe(false);
    expect(seven.textContent).toBe('Claim');
  });

  it('WRITES THE WATERMARK AND THE BOX, AND OPENS IT', async () => {
    await show({ lifeDays: 7, lifeDayAt: justNow });
    const btn = rowFor('Mythic Loot Box').querySelector('.dc-claim');
    await act(async () => { btn.click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });

    const claim = h.writes.find(w => 'mythicDaysThrough' in w);
    expect(claim, 'nothing was written').toBeTruthy();
    expect(claim.mythicDaysThrough, 'the watermark did not advance by the ladder').toBe(7);
    expect(claim['freeBoxes.loot_mythic']).toEqual({ __inc: 1 });
    expect(claim.coins, 'a claim moved coins').toBeUndefined();
    expect(h.opened, 'the box was banked but never opened').toEqual(['loot_mythic']);
  });

  it('ADVANCES BY THE LADDER, NOT TO TODAY — at fifteen days', async () => {
    /**
     * Fifteen days is the ONLY shape that tells the two formulas apart, and
     * the test above uses seven, where "was + 7" and "today" are both 7. With
     * the store rewritten to write `next.days` it passed happily.
     *
     * The stakes are a player's second earned box: at 15 days two mythic boxes
     * are owed, and writing 15 hands over one and swallows the other.
     */
    await show({ lifeDays: 15, lifeDayAt: justNow });
    await act(async () => { rowFor('Mythic Loot Box').querySelector('.dc-claim').click(); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });

    const claim = h.writes.find(w => 'mythicDaysThrough' in w);
    expect(claim.mythicDaysThrough, 'the second earned box was swallowed').toBe(7);
  });

  it('COUNTS A READY BOX IN THE FOLDED HEADER', async () => {
    /**
     * The fold is closed by default on a phone, so a claimable box that only
     * appears once the card is opened is a box nobody collects. The day's three
     * already count toward this; a thank-you box is the one MORE likely to be
     * missed, because nothing the player did today put it there.
     */
    // The summary only exists while the card is SHUT — Collapsible renders it
    // in place of the body — so the fold is the state under test.
    await show({ lifeDays: 7, lifeDayAt: justNow }, { folded: true });
    expect(document.querySelector('.dc-thanks-row'),
      'the card is not actually folded').toBeNull();
    expect(document.querySelector('.clps-summary').textContent).toContain('to claim');
  });

  it('and does not claim to have one when nothing is ready', async () => {
    // The other half. Without it the test above passes on a header that says
    // "to claim" whatever the document holds.
    await show({ lifeDays: 3, lifeDayAt: justNow }, { folded: true });
    expect(document.querySelector('.clps-summary').textContent).not.toContain('to claim');
  });
});

describe('crediting the day', () => {
  it('CREDITS ONE DAY WHEN THE APP IS OPENED', async () => {
    await show({ lifeDays: 3, lifeDayAt: longAgo });
    const credit = h.writes.find(w => 'lifeDays' in w);
    expect(credit, 'opening the app credited nothing').toBeTruthy();
    expect(credit.lifeDays).toEqual({ __inc: 1 });
    // A SERVER stamp. The rule requires lifeDayAt to equal request.time, so a
    // local Date here would be refused — and refused writes are invisible
    // except as PERMISSION_DENIED lines in the error log.
    expect(credit.lifeDayAt).toEqual({ __server: true });
  });

  it('CREDITS NOTHING WHEN TODAY IS ALREADY COUNTED', async () => {
    /**
     * "I will log on 7 times in one day and I will get the mythic box... if you
     * log on 100+ times in one day it should only count as 1."
     *
     * It really did, for one account. users/{uid} carried
     * `allow write: if isAdminEmail()`, an unconditional bypass taken before
     * any validator, so the 20-hour cooldown never applied to the owner —
     * seven opens, seven days, a Mythic box. Every ordinary player was
     * correctly stuck on one, which is why nobody else saw it.
     *
     * The rules bind the owner now too (the bypass carves out `lifeDayAt`).
     * This check stays because it is the CALENDAR day, which a rule measuring a
     * 20-hour gap cannot express — and because it stops the app sending a write
     * the server would refuse.
     */
    const { todayDateStr } = await import('../../utils/dayKey');
    await show({ lifeDays: 3, lifeDayAt: longAgo, lifeDayKey: todayDateStr() });
    expect(h.writes.find(w => 'lifeDays' in w),
      'a day was credited twice on the same calendar day').toBeFalsy();
  });

  it('credits the first open of a NEW day, cooldown or not', async () => {
    // The other half: yesterday's key must not freeze the ladder.
    await show({ lifeDays: 3, lifeDayAt: longAgo, lifeDayKey: '2000-01-01' });
    const credit = h.writes.find(w => 'lifeDays' in w);
    expect(credit, 'a new day was never credited').toBeTruthy();
    const { todayDateStr } = await import('../../utils/dayKey');
    expect(credit.lifeDayKey, 'the write did not record which day it counted for')
      .toBe(todayDateStr());
  });

  it('CREDITS NOTHING INSIDE THE COOLDOWN', async () => {
    await show({ lifeDays: 3, lifeDayAt: justNow });
    expect(h.writes.find(w => 'lifeDays' in w),
      'a second day was credited minutes after the first').toBeFalsy();
  });

  it('CREDITS NOTHING ON A RELOAD WHILE THE STAMP IS STILL PENDING', async () => {
    /**
     * The reported bug, at the level a player meets it: "you can just keep
     * logging on and off the app over and over and that will change the mythic
     * box and eternal box."
     *
     * Logging off and on is a fresh MOUNT, so the once-per-session latch is
     * gone. What stops a second credit has to be the document itself — and the
     * document, moments after a credit, carries lifeDays but a NULL lifeDayAt,
     * because a serverTimestamp reads back null until the server confirms it.
     *
     * That state is what this renders. A write here is the bug.
     */
    await show({ lifeDays: 4, lifeDayAt: null });
    expect(h.writes.find(w => 'lifeDays' in w),
      'a reload with the stamp still in flight credited another day').toBeFalsy();
  });

  it('DOES NOT LOOP WHEN THE WRITE COMES BACK', async () => {
    /**
     * The one that would not look like a bug. The credit changes lifeDays on
     * the very document the card is subscribed to, so the snapshot fires again
     * with new data and the effect re-runs. Without the latch that is an
     * unbounded stream of writes for as long as the page is open — every one of
     * them refused by the cooldown, every one of them a fault in the log.
     *
     * Simulated by pushing new snapshots the way Firestore would.
     */
    await show({ lifeDays: 3, lifeDayAt: longAgo });
    for (let i = 0; i < 5; i++) {
      // A REAL snapshot, through the listener the card registered. The stamp
      // stays old on purpose: in production the server's stamp would move and
      // stop the loop by itself, so leaving it stale is what isolates the latch
      // as the thing being tested rather than the cooldown standing in for it.
      await act(async () => { h.push({ lifeDays: 4 + i, lifeDayAt: longAgo }); });
    }
    expect(h.writes.filter(w => 'lifeDays' in w).length,
      'the day credit fired more than once').toBe(1);
  });
});

describe('the counter only moves when the server says so', () => {
  it('IGNORES A SNAPSHOT CARRYING THE CLIENT\'S OWN UNCONFIRMED WRITE', async () => {
    /**
     * The report, twice over: "when I log in each time the Thanks for playing
     * increases, and it does each time I rejoin it in the same day."
     *
     * The day was never credited. The 20-hour rule refuses every repeat —
     * four attempts in a row against the emulator leave lifeDays at 1. What
     * the player saw was their own write, applied to the local cache before
     * the server had a say, and rolled back a moment later.
     *
     * A snapshot with hasPendingWrites is exactly that write. The bar must not
     * move for it.
     */
    await show({ lifeDays: 6, lifeDayAt: justNow, mythicDaysThrough: 0 });
    await act(async () => {
      h.push({ lifeDays: 7, lifeDayAt: null, mythicDaysThrough: 0 }, true);
    });
    expect(rowFor('Mythic Loot Box').textContent,
      'an unconfirmed write moved the progress bar').toContain('6 / 7 days');
  });

  it('draws the same document once the server has confirmed it', async () => {
    // The control. Without this the test above passes on a card that never
    // renders progress at all.
    await show({ lifeDays: 6, lifeDayAt: justNow, mythicDaysThrough: 0 });
    expect(rowFor('Mythic Loot Box').textContent).toContain('6 / 7 days');
  });

  it('CATCHES UP WHEN THE WRITE IS ACKNOWLEDGED', async () => {
    // A credited day must still appear — just a beat later, when it is real.
    // Otherwise this fix trades a wrong number for a frozen one.
    await show({ lifeDays: 6, lifeDayAt: justNow, mythicDaysThrough: 0 });
    await act(async () => { h.push({ lifeDays: 7, lifeDayAt: null, mythicDaysThrough: 0 }, true); });
    await act(async () => { h.push({ lifeDays: 7, lifeDayAt: justNow, mythicDaysThrough: 0 }); });
    expect(rowFor('Mythic Loot Box').textContent, 'a confirmed day never showed up')
      .toContain('7 / 7 days');
  });

  it('SHOWS NOTHING RATHER THAN ZERO BEFORE THE DOCUMENT ARRIVES', async () => {
    /**
     * THE ACTUAL BUG, and the one two earlier fixes walked straight past.
     *
     * `me` is null until the first snapshot lands and loginBoxProgress(null)
     * answers "0 days" — so every app open printed "0 days logged" and
     * "0 / 7 days" with total confidence, then snapped to the real numbers.
     * Two screenshots a minute apart showed exactly that: 0/7 and 0/21 in one,
     * 5/7 and 12/21 in the other. Opening the app repeatedly looked like the
     * counter climbing, because every time it climbed from zero.
     *
     * Zero is a real value here — it is what a new player has — so it can
     * never be allowed to stand in for "not known yet".
     */
    await show({ lifeDays: 12 }, { silent: true });
    expect(text(), 'the card claimed zero days before it had loaded any')
      .not.toContain('0 days logged');
    expect(text(), 'a progress bar was drawn from a document that had not arrived')
      .not.toContain('0 / 7 days');
    // The LOADING ROW itself, not just the heading. Asserting on "Thanks for
    // playing" alone passed with the row deleted — that string is in the
    // header, which renders either way, so the check was decoration.
    expect(text(), 'the section says nothing at all about why it is empty')
      .toContain('Loading days');
  });

  it('STILL RENDERS WHEN THE FIRST SNAPSHOT CARRIES A PENDING WRITE', async () => {
    // The other side of ignoring pending snapshots: a write still queued when
    // the app opens must not leave the card stuck on "Loading days" until
    // the connection comes back. Something stale beats something frozen.
    await show({ lifeDays: 12, lifeDayAt: justNow, eternalDaysThrough: 0 }, { pending: true });
    expect(text(), 'a queued write left the panel loading for ever')
      .toContain('12 days logged');
  });
});

describe('the snapshot the card mounted with can be behind', () => {
  it('CREDITS NOTHING WHEN THE DOCUMENT ALREADY SAYS TODAY, however stale the snapshot', async () => {
    /**
     * THE REPORT, WITH ITS OWN EVIDENCE. A phone on the build carrying the
     * calendar-day guard showed, in its own debug panel, `lifeDayKey` already
     * set to today - while `lifeDays` went 20 to 22 inside one minute.
     *
     * Every link in the deployed bundle checked out: the minified alias for
     * dayAlreadyCounted, the alias for todayDateStr, the order of the checks.
     * What was left is the only thing static analysis could not see - the
     * snapshot handed to creditLoginDay was BEHIND the document it describes.
     *
     * So the decision is no longer made from it. This is that exact shape: a
     * mount snapshot with no day key at all, and a server document that has
     * today's. One credit here is the bug.
     */
    const { todayDateStr } = await import('../../utils/dayKey');
    h.server = { lifeDays: 22, lifeDayKey: todayDateStr(), lifeDayAt: justNow };
    await show({ lifeDays: 20, lifeDayAt: longAgo });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.writes.find(w => 'lifeDays' in w),
      'a stale snapshot credited a day the document had already counted')
      .toBeFalsy();
  });

  it('the fresh DAY KEY alone is enough to stop it', async () => {
    // Isolates the key check: the fresh stamp is old, so the cooldown would
    // wave this through. Without both cases the two guards cover for each
    // other and neither is individually necessary — sabotaging either failed
    // nothing until this existed.
    const { todayDateStr } = await import('../../utils/dayKey');
    h.server = { lifeDays: 22, lifeDayKey: todayDateStr(), lifeDayAt: longAgo };
    await show({ lifeDays: 20, lifeDayAt: longAgo });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.writes.find(w => 'lifeDays' in w),
      'the day key was not consulted on the fresh copy').toBeFalsy();
  });

  it('the fresh COOLDOWN alone is enough to stop it', async () => {
    // The mirror: no key on the server copy at all, but the stamp is recent.
    // This is the shape of the reported document — 48 seconds between writes.
    h.server = { lifeDays: 22, lifeDayAt: justNow };
    await show({ lifeDays: 20, lifeDayAt: longAgo });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.writes.find(w => 'lifeDays' in w),
      'the cooldown was measured against the stale snapshot').toBeFalsy();
  });

  it('still credits when the SERVER agrees the day is new', async () => {
    // The control. Without it the test above passes on a function that never
    // credits anybody anything.
    h.server = { lifeDays: 20, lifeDayKey: '2000-01-01', lifeDayAt: longAgo };
    await show({ lifeDays: 20, lifeDayAt: longAgo });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const { todayDateStr } = await import('../../utils/dayKey');
    const credit = h.writes.find(w => 'lifeDays' in w);
    expect(credit, 'a genuinely new day was never credited').toBeTruthy();
    expect(credit.lifeDayKey).toBe(todayDateStr());
  });
});

describe('the device latch', () => {
  it('CREDITS NOTHING TWICE ON ONE DEVICE IN ONE DAY, whatever the document says', async () => {
    /**
     * The flattest possible statement of the ask - "if you log on 100+ times in
     * one day it should only count as 1" - written where nothing can be stale.
     *
     * Five rounds fixed real things without stopping the report: the pending
     * server timestamp, the unconfirmed-write render, the admin bypass, the
     * calendar day, the stale mount snapshot. Each was correct. None of them
     * ended it. This one does not depend on being right about why: the device
     * remembers the day it credited and will not try again on that day.
     *
     * The document here is DELIBERATELY the shape that credits - old stamp, no
     * key - so the latch is the only thing that can stop the second open.
     */
    const stale = { lifeDays: 20, lifeDayAt: longAgo };
    h.server = { ...stale };
    await show(stale);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.writes.filter(w => 'lifeDays' in w),
      'the first open of a new day was not credited').toHaveLength(1);

    // Log out and back in: a brand new mount, everything reset except the
    // device. This is the exact sequence in the report.
    document.body.innerHTML = '';
    h.writes = [];
    await show(stale);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.writes.filter(w => 'lifeDays' in w),
      'logging out and back in credited a second day on the same device')
      .toHaveLength(0);
  });

  it('does not latch a day it never credited', async () => {
    // The control: a device that has credited nothing must still be able to.
    // Otherwise this guard would quietly freeze the ladder for everybody.
    const fresh = { lifeDays: 20, lifeDayAt: longAgo };
    h.server = { ...fresh };
    await show(fresh);
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(h.writes.filter(w => 'lifeDays' in w)).toHaveLength(1);
  });

  it('SAYS WHY IN THE ADMIN PANEL, so the next report is one line', async () => {
    const { todayDateStr } = await import('../../utils/dayKey');
    h.server = { lifeDays: 22, lifeDayKey: todayDateStr(), lifeDayAt: justNow };
    await show({ lifeDays: 20, lifeDayAt: longAgo });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const { lastCreditReason } = await import('../../utils/economy/loginBoxStore');
    expect(lastCreditReason, 'the decision left no trace').toContain(todayDateStr());
  });
});
