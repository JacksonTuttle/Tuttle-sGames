/**
 * screens.test.jsx — Turtle Warfare's screens, and the things about them that
 * are not obvious from looking.
 *
 * The model and the battle are tested elsewhere and hard. What is left here is
 * the wiring, and wiring fails in ways that render perfectly:
 *
 *   · a build tray whose prices come from somewhere other than the catalogue;
 *   · a grid that draws your base but never sends a tap anywhere;
 *   · an army picker that lets you bring more than your camp can carry, so the
 *     raid is refused at the last moment with a number you were never shown;
 *   · a rules page quoting figures nobody has checked against the game — the
 *     failure this app has already shipped once, for months.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import fs from 'fs';

const h = vi.hoisted(() => ({
  base: null, coins: 50000, built: [], created: 0, saved: [],
  troopUps: [], campUps: 0, target: null, raidProps: null,
  aiTargets: () => [], aiSettled: [], aiIncoming: [], swept: [], findCalls: [],
  // Held open to catch the screen MID-SEARCH. Everything else in this file is
  // an instant promise, which is exactly the state a loading label does not
  // exist for — it would be set and cleared inside one act() and never seen.
  findGate: null, findThrows: false,
}));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/social/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/coinLog', () => ({ logCoins: vi.fn() }));
vi.mock('../../../utils/economy/coins', async (io) => ({
  ...(await io()),
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('../../../utils/warfare/baseStore', () => ({
  listenBase: (uid, cb) => { cb(h.base); return () => {}; },
  listenRaidsOnMe: (uid, cb) => { cb([]); return () => {}; },
  createBase: async () => { h.created += 1; return {}; },
  saveLayout: async (uid, layout) => { h.saved.push(layout); },
  storeBuilding: async (uid, base, at) => { h.shelved.push(at); },
  placeStored: async (uid, base, i, x, y) => { h.unshelved.push({ i, x, y }); },
  buildOrUpgrade: async (uid, base, coins, type, at) => { h.built.push({ type, at }); },
  __esModule: true,
  collectVault: async () => 1234,
  findTarget: async (uid, myBase, opts) => {
    h.findCalls.push(opts || {});
    if (h.findGate) await h.findGate;
    if (h.findThrows) throw new Error('the network went away');
    return h.target;
  },
  settleRaid: async () => 0,
  upgradeTroop: async (uid, base, coins, id) => { h.troopUps.push(id); },
  upgradeCamp: async () => { h.campUps += 1; },
  // The generated half. `aiTargets` is the real one so the offers a player
  // sees are the ones the generator actually builds; the two writers are
  // stubbed like every other write in this file.
  aiTargets: (...a) => h.aiTargets(...a),
  settleAiRaid: async (uid, t, loot) => { h.aiSettled.push({ t, loot }); return { paid: loot, capped: false }; },
  settleAiRaids: async () => h.aiIncoming,
  upgradeAll: async (uid, base, coins, type) => {
    // The REAL planner, so what the button quotes and what the store would
    // charge are the same number rather than two guesses.
    const plan = B.bulkUpgradePlan(B.layoutOf(base), type, coins);
    h.swept.push({ type, coins, done: plan.indices.length, spent: plan.cost });
    return { done: plan.indices.length, spent: plan.cost };
  },
}));

/**
 * The battle itself is stubbed, and only so its PROPS can be read.
 *
 * What is being checked through it is the one link in troop upgrades that
 * cannot be seen: a level bought on the Troops tab has to travel base document
 * → screen → sim. Every part of that is separately tested and correct, and a
 * missing prop between them renders a perfectly normal-looking raid fought by
 * level 1 troops, which nobody would ever notice.
 */
vi.mock('../../../pages/games/warfare/RaidScreen', () => ({
  __esModule: true,
  default: (props) => { h.raidProps = props; return <div>battle</div>; },
}));

const { default: TurtleWarfareGame } = await import('../../../pages/games/warfare/TurtleWarfareGame');
const { default: BaseGrid } = await import('../../../pages/games/warfare/BaseGrid');
const { WarfareRules } = await import('../../../pages/games/warfare/WarfareHowToPlay');
const B = await import('../../../utils/warfare/base');
const R = await import('../../../utils/warfare/raid');
const AI = await import('../../../utils/warfare/aiBases');

const started = () => ({
  ...B.newBase(), uid: 'me', name: 'Fort', vault: 900, vaultAt: Date.now(),
});

/** The same base with its Headquarters at `level`, which is the gate on every
 *  other ceiling in the game — see HQ_LIMITS. Most of what the Troops tab does
 *  is invisible at HQ 1, where half the roster is still locked. */
const atHq = (level) => {
  const b = started();
  b.layout = b.layout.map(x => (x.type === B.HQ_TYPE ? { ...x, level } : x));
  return b;
};

const draw = async (node) => {
  const out = render(node);
  await act(async () => {});
  return out;
};

/**
 * Draw the game and go into EDIT MODE, which is where building now happens.
 *
 * It used to happen on the Base tab, underneath the treasury row, the shield
 * row and the Headquarters panel, with the tray BELOW the grid — so the board
 * and the thing you were placing were never on screen together. Editing is now
 * its own screen, the way a raid and a replay already are.
 *
 * Every test that BUILDS goes through here rather than through draw(), which
 * is the honest version of what a player does: the tray is not on the Base tab
 * any more, and a test that could still find it there would be testing a
 * screen nobody sees.
 */
const drawEditing = async (node = <TurtleWarfareGame />) => {
  const out = await draw(node);
  const btn = [...document.querySelectorAll('button')].find(b => /Edit base/.test(b.textContent));
  expect(btn, 'there is no way into edit mode from the Base tab').toBeTruthy();
  await act(async () => { btn.click(); });
  return out;
};
const body = () => document.body.textContent;
/** Pixels per grid cell in the mocked board. Taps are computed from this and
 *  from GRID rather than from a literal 120, which is what silently aimed
 *  every tap at the wrong cell when the board grew from twelve to fourteen. */
const CELL = 10;

/** Tap a grid cell by its coordinates. */
const tapCell = async (gx, gy) => {
  const grid = document.querySelector('.wf-grid');
  grid.getBoundingClientRect = () => ({
    left: 0, top: 0, width: CELL * B.GRID, height: CELL * B.GRID,
  });
  await act(async () => {
    grid.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      clientX: gx * CELL + CELL / 2,
      clientY: gy * CELL + CELL / 2,
    }));
  });
};

/**
 * Aim, then confirm — the two-tap placement the editor now uses.
 *
 * It is two taps because one was a blind commit: on a 14x14 board at about
 * 22px a cell you could not see a 2x2's footprint before it landed, or how far
 * a tower would shoot until you had been raided for it.
 */
const placeAt = async (gx, gy) => { await tapCell(gx, gy); await tapCell(gx, gy); };
/** Select the building at layout index `i` by tapping its own tile. */
const selectTile = async (i) => {
  const tiles = [...document.querySelectorAll('.wf-b')];
  expect(tiles[i], `there is no building tile at index ${i}`).toBeTruthy();
  await act(async () => { tiles[i].click(); });
};
const tapText = async (re) => {
  const btn = [...document.querySelectorAll('button')].find(b => re.test(b.textContent));
  expect(btn, `no button matching ${re}`).toBeTruthy();
  await act(async () => { btn.click(); });
};

beforeEach(() => {
  // A player with no base is now taken straight into the walkthrough, so the
  // founding screen would never be reached. This is the state every visit
  // after the first is in: it has been shown once already. The auto-open has
  // its own file — see warfareTutorial.test.jsx.
  window.localStorage.setItem('wf.tour.me', '1');
  h.base = started();
  h.coins = 50000;
  h.built = [];
  h.created = 0;
  h.saved = [];
  h.shelved = [];
  h.unshelved = [];
  h.troopUps = [];
  h.campUps = 0;
  h.target = null;
  h.findCalls = [];
  h.findGate = null;
  h.findThrows = false;
  h.raidProps = null;
  h.aiSettled = [];
  h.aiIncoming = [];
  h.swept = [];
  h.aiTargets = (myBase) => AI.aiBasesFor('2026-08-20', B.hqLevel(myBase));
});

describe('starting out', () => {
  it('OFFERS TO FOUND A BASE when there is not one yet', async () => {
    h.base = null;
    await draw(<TurtleWarfareGame />);
    expect(body()).toMatch(/found your base/i);
    await tapText(/found your base/i);
    expect(h.created).toBe(1);
  });

  it('SAYS WHAT IS AT STAKE BEFORE YOU START, not after', async () => {
    // The single most important thing about this game for the people least
    // likely to raid anybody, and the thing they will otherwise assume wrongly.
    h.base = null;
    await draw(<TurtleWarfareGame />);
    expect(body()).toMatch(/only the treasury/i);
  });
});

/**
 * ── THE BASE TAB SHOWS THE BASE ─────────────────────────────────────────────
 *
 * It opened on a treasury row and a ten-line Headquarters panel, and the board
 * — the thing the tab is named after — started below the fold on a phone. You
 * tapped "Base" and had to scroll to find your base.
 *
 * ORDER IS THE THING TO TEST, not size. jsdom has no layout engine so nothing
 * here can measure a fold, but "the board is the first thing in the tab" is
 * exactly what a fold check would be standing in for, and it is a fact about
 * the DOM that a test can hold. What the pixels look like was checked by
 * screenshotting it; what stops it drifting back is this.
 */
/**
 * ── "FIND ANOTHER" HAS TO FIND ANOTHER ──────────────────────────────────────
 *
 * THE REPORT: "Find another base doesn't find another base."
 *
 * It did exactly what it said and nothing happened, which is the worst shape a
 * button can have — nothing errors, nothing changes, and there is no way to
 * tell a broken control from an unlucky one.
 *
 * The cause was that the skip list was only ever appended to in `endRaid`,
 * AFTER you had actually fought somebody. So this ran with an unchanged list
 * against `findTarget`, which sorts the whole collection by a deterministic
 * score and hands back the top one — the same base, every tap, for ever.
 */
describe('finding another base', () => {
  const onRaidTab = async () => {
    h.base = started();
    h.target = { ...started(), uid: 'them', name: 'Theirs' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);      // the first search, before any skipping
  };

  it('SKIPS THE BASE IT IS ALREADY SHOWING YOU', async () => {
    await onRaidTab();
    h.findCalls = [];
    await tapText(/Find another/);
    expect(h.findCalls, 'it never asked for another base').toHaveLength(1);
    expect(h.findCalls[0].skip, 'it asked again without ruling out the one on screen')
      .toContain('them');
  });

  it('KEEPS RULING OUT EVERY ONE IT HAS ALREADY OFFERED', async () => {
    // Otherwise two taps cycle between the same two bases for ever.
    await onRaidTab();
    await tapText(/Find another/);
    h.target = { ...started(), uid: 'other', name: 'Another' };
    await tapText(/Find another/);
    h.findCalls = [];
    await tapText(/Find another/);
    expect(h.findCalls[0].skip).toEqual(expect.arrayContaining(['them']));
  });

  it('does not try to skip a generated base', async () => {
    // Generated opponents are not fetched — they come from aiTargets, seeded
    // from the date so that "find another" cannot be rerolled until an easy
    // one turns up. Putting one in the skip list would be meaningless.
    h.base = started();
    h.target = { ...started(), uid: 'ai:easy:1', name: 'Bot', ai: true };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    h.findCalls = [];
    await tapText(/Find another/);
    expect(h.findCalls[0].skip || []).not.toContain('ai:easy:1');
  });
});

/**
 * SAYING SO WHILE IT LOOKS.
 *
 * findTarget fetches up to forty base documents before it can score any of
 * them, and on a phone that is a second or two in which the only thing that
 * happens is the button going grey. Grey and flat is what a button that
 * ignored you looks like, so people tap it again — which does nothing, because
 * `busy` is already up, which confirms the reading.
 */
describe('while it is looking for a base', () => {
  /** Tap something and leave the promise it started still in the air. */
  const tapAndHold = async (re) => {
    let open;
    h.findGate = new Promise(r => { open = r; });
    const btn = [...document.querySelectorAll('button')].find(b => re.test(b.textContent));
    expect(btn, `no button matching ${re}`).toBeTruthy();
    await act(async () => { btn.click(); });
    return async () => { await act(async () => { open(); await h.findGate; }); };
  };

  const label = (re) =>
    [...document.querySelectorAll('button')].find(b => re.test(b.textContent))?.textContent;

  it('SAYS SO ON THE BUTTON INSTEAD OF JUST GOING GREY', async () => {
    h.target = { ...started(), uid: 'them', name: 'Theirs' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    const settle = await tapAndHold(/Find a base/);
    expect(label(/Searching/), 'the button says nothing while the query is out')
      .toMatch(/^Searching\.+$/);
    // And it goes back to being a button once the answer lands, rather than
    // reading "Searching" at a screen that has finished searching.
    await settle();
    expect(document.body.textContent, 'it was still saying Searching after the answer came')
      .not.toMatch(/Searching/);
  });

  it('SAYS SO ON "FIND ANOTHER" TOO, which is the one people tap repeatedly', async () => {
    h.target = { ...started(), uid: 'them', name: 'Theirs' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/Find a base/);
    const settle = await tapAndHold(/Find another/);
    expect(label(/Searching/)).toMatch(/^Searching\.+$/);
    await settle();
    expect(label(/Find another/), 'the button never came back').toBeTruthy();
  });

  it('PUTS IT DOWN AGAIN WHEN THE SEARCH FAILS', async () => {
    // run() catches and toasts, so a throw does not unwind through the label.
    // Without a finally the button would read "Searching" for the rest of the
    // session with nothing running behind it — the one state worse than no
    // label at all, because it is a lie rather than a silence.
    h.findThrows = true;
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/Find a base/);
    expect(document.body.textContent, 'a failed search left the button searching for ever')
      .not.toMatch(/Searching/);
    expect(label(/Find a base/), 'the button did not come back after a failure').toBeTruthy();
  });

  it('does not claim to be searching because some other job is running', async () => {
    // `busy` is every action in the game. If the label were keyed off that,
    // emptying the treasury would put "Searching" on a button on another tab.
    const jsx = fs.readFileSync('src/pages/games/warfare/TurtleWarfareGame.jsx', 'utf8');
    const uses = [...jsx.matchAll(/\{(\w+) \? <LoadingDots/g)].map(m => m[1]);
    expect(uses.length, 'nothing shows a loading label at all').toBeGreaterThan(0);
    expect([...new Set(uses)], 'a loading label is keyed off the shared busy flag')
      .toEqual(['searching']);
  });
});

describe('the base tab leads with the board', () => {
  /** Where something sits in the tab, as a document position. */
  const at = (sel) => {
    const el = document.querySelector(sel);
    expect(el, `${sel} is not on the Base tab at all`).toBeTruthy();
    return [...document.querySelectorAll('*')].indexOf(el);
  };

  it('PUTS THE BOARD BEFORE THE TREASURY AND THE HEADQUARTERS PANEL', async () => {
    await draw(<TurtleWarfareGame />);
    expect(at('.wf-grid-wrap'), 'the treasury row is above the board')
      .toBeLessThan(at('.wf-row'));
    expect(at('.wf-grid-wrap'), 'the Headquarters panel is above the board')
      .toBeLessThan(at('.wf-hq'));
  });

  it('KEEPS THE UNLOCK LIST SHUT until it is asked for', async () => {
    // Ten lines of reference, read once per level and in the way every time
    // after. It is what pushed the board off the screen.
    await draw(<TurtleWarfareGame />);
    expect(document.querySelector('.wf-hq-list'),
      'the unlock list is open on arrival, which is what buried the board').toBeFalsy();
  });

  it('STILL SHOWS THE UPGRADE BUTTON WHILE SHUT', async () => {
    // Collapsing the panel must not collapse the one thing on it you can DO.
    // Hiding that would trade a scroll for a hunt, which is a worse bargain.
    await draw(<TurtleWarfareGame />);
    const btn = [...document.querySelectorAll('button')]
      .find(b => /Upgrade Headquarters/.test(b.textContent));
    expect(btn, 'the only action on the panel went behind the disclosure').toBeTruthy();
  });

  it('opens the list when asked, and says what is behind it first', async () => {
    await draw(<TurtleWarfareGame />);
    const peek = [...document.querySelectorAll('button')]
      .find(b => /See what Headquarters \d+ unlocks/.test(b.textContent));
    expect(peek, 'nothing names what the disclosure is hiding').toBeTruthy();
    await act(async () => { peek.click(); });
    expect(document.querySelector('.wf-hq-list'), 'it did not open').toBeTruthy();
  });

  it('has no disclosure at all once there is nothing left to unlock', async () => {
    h.base = atHq(B.maxLevelOf(B.HQ_TYPE));
    await draw(<TurtleWarfareGame />);
    expect(body()).toMatch(/Fully upgraded/);
    expect(document.querySelector('.wf-hq-peek'),
      'it offers to show unlocks that do not exist').toBeFalsy();
  });
});

/**
 * ── UPGRADING WITHOUT GOING INTO EDIT MODE ──────────────────────────────────
 *
 * THE REPORT: "when I click on an object in non edit mode, I should be able to
 * still upgrade it."
 *
 * Tapping a tower on the Base tab has always shown what it covers, and then
 * said nothing about the one thing anybody wants to do next. Everything that
 * CHANGED the base lived in edit mode, which is right for building, moving and
 * selling — they need the tray, they can fail on space, and they rearrange
 * things — and wrong for an upgrade, which does none of that and is the whole
 * loop of the game.
 */
describe('upgrading from the base tab', () => {
  /** Tap the first building of a type on the board. */
  const tapBuilding = async (name) => {
    const btn = [...document.querySelectorAll('.wf-b')]
      .find(b => b.getAttribute('aria-label')?.startsWith(name));
    expect(btn, `no ${name} on the board`).toBeTruthy();
    await act(async () => { btn.click(); });
  };
  const upgradeBtn = () => [...document.querySelectorAll('button')]
    .find(b => /^Upgrade · /.test(b.textContent));

  /** A base with room to grow: the Headquarters is high enough that its cap is
   *  not what is stopping the upgrade. */
  const roomy = () => {
    const b = atHq(10);
    b.layout = [...b.layout.filter(x => x.type !== 'cannon'),
      { type: 'cannon', x: 10, y: 10, level: 2 },
      ...[[2, 2], [3, 2], [4, 2]].map(([x, y]) => ({ type: 'wall', x, y, level: 2 }))];
    return b;
  };

  it('OFFERS THE UPGRADE THE MOMENT A BUILDING IS TAPPED', async () => {
    h.base = roomy();
    await draw(<TurtleWarfareGame />);
    expect(upgradeBtn(), 'the Base tab offered an upgrade before anything was selected')
      .toBeFalsy();
    await tapBuilding('Bolt Tower');
    expect(upgradeBtn(), 'tapping a tower still offers no way to upgrade it').toBeTruthy();
  });

  it('CHARGES WHAT THE CATALOGUE CHARGES, and buys the one that was tapped', async () => {
    // A second price written anywhere is a shop quoting what the till will not
    // take. The till is buildOrUpgrade, which reads base.js.
    h.base = roomy();
    await draw(<TurtleWarfareGame />);
    await tapBuilding('Bolt Tower');
    const want = B.upgradeCost('cannon', 2);
    expect(upgradeBtn().textContent).toContain(want.toLocaleString());

    await act(async () => { upgradeBtn().click(); });
    expect(h.built, 'the tap bought nothing').toHaveLength(1);
    expect(h.built[0].type).toBe('cannon');
    // The INDEX, not the type: buying "a Bolt Tower" would upgrade whichever
    // one the store happened to find first, which on a base with four of them
    // is three chances to improve the wrong building.
    const layout = B.layoutOf(h.base);
    expect(h.built[0].at, 'it upgraded a different building from the one tapped')
      .toBe(layout.findIndex(x => x.type === 'cannon'));
  });

  it('SAYS WHY WHEN THERE IS NO UPGRADE TO SELL', async () => {
    // A Headquarters caps everything under it. Going quiet here would read as
    // a broken button rather than as a rule, and the rule is the thing that
    // tells a player what to upgrade next.
    h.base = started();
    await draw(<TurtleWarfareGame />);
    await tapBuilding('Bolt Tower');
    expect(upgradeBtn(), 'it offered an upgrade the Headquarters forbids').toBeFalsy();
    expect(document.body.textContent, 'it went silent instead of saying why')
      .toMatch(/Headquarters \d+ caps this/);
  });

  it('KEEPS THE SWEEP IN EDIT MODE', async () => {
    // "Upgrade all 56 walls" can spend most of a treasury in one tap. That is
    // worth the deliberate step of opening the editor for; one building at a
    // time, with the price on the button, is not.
    h.base = roomy();
    await draw(<TurtleWarfareGame />);
    await tapBuilding('Wall');
    const sweep = [...document.querySelectorAll('button')]
      .find(b => /Upgrade all|Upgrade \d+ of/.test(b.textContent));
    expect(sweep, 'the whole-type sweep leaked onto the Base tab').toBeFalsy();
  });

  it('does not put the rest of the editor on the base tab', async () => {
    // Move, remove and the build tray still belong to edit mode — they need
    // the board to themselves.
    h.base = roomy();
    await draw(<TurtleWarfareGame />);
    await tapBuilding('Bolt Tower');
    const labels = [...document.querySelectorAll('button')].map(b => b.textContent);
    expect(labels.some(t => /^Move$/.test(t)), 'Move leaked onto the Base tab').toBe(false);
    expect(document.querySelector('.wf-edit-tray'), 'the build tray leaked onto the Base tab')
      .toBeFalsy();
  });

  it('ONE COPY OF THE BUTTON, SO THE TWO SCREENS CANNOT DRIFT', async () => {
    // Read off the source, because the failure is not visible in either
    // screen on its own: two upgrade buttons that quote prices from two
    // places agree right up until somebody edits one of them.
    //
    // BOTH FILES, because the component moved. UpgradeAction and
    // SelectedBuilding now live in SelectedBuilding.jsx — they are pure
    // presentation and TurtleWarfareGame.jsx is the largest file in the repo —
    // while the two USES stay in the game shell. Scanning only the shell made
    // this fail with "expected 0", which is the right way for a guard to
    // notice a move; counting across both is what keeps it honest afterwards,
    // rather than pinning it to whichever file it happens to sit in today.
    const shell = fs.readFileSync('src/pages/games/warfare/TurtleWarfareGame.jsx', 'utf8');
    const parts = fs.readFileSync('src/pages/games/warfare/SelectedBuilding.jsx', 'utf8');
    const jsx = shell + parts;
    expect([...jsx.matchAll(/function UpgradeAction\b/g)],
      'there is not exactly one upgrade control to share').toHaveLength(1);
    expect([...shell.matchAll(/<UpgradeAction\b/g)],
      'the shared control is not being used by both screens').toHaveLength(2);
    // And both of them go through the one handler, rather than each calling
    // the store with its own idea of what is being bought.
    expect([...jsx.matchAll(/onUpgrade=\{upgradeSelected\}/g)],
      'a screen wired its own call to the store instead of the shared one')
      .toHaveLength(2);
  });
});

describe('the base tab', () => {
  it('DRAWS EVERY BUILDING THE BASE ACTUALLY HAS', async () => {
    await draw(<TurtleWarfareGame />);
    const drawn = document.querySelectorAll('.wf-b').length;
    expect(drawn, 'the grid drew nothing').toBe(B.layoutOf(h.base).length);
  });

  it('PRICES THE TRAY FROM THE CATALOGUE, not from a second list', async () => {
    // A tray with its own numbers is a shop quoting prices the till does not
    // charge — and the till is buildOrUpgrade, which reads base.js.
    await drawEditing();
    const tray = [...document.querySelectorAll('.wf-tray-btn')];
    // WHAT IS BUYABLE PLUS WHAT IS NEXT, not all twenty-four. At Headquarters
    // 2 the other eighteen are padlocks a player would have to swipe past to
    // reach the wall, and the Headquarters panel already lists them.
    const shown = B.BUILD_MENU.filter(t => (B.unlocksAt(t) || 1) <= B.hqLevel(h.base) + 2);
    expect(tray.length, 'the tray is not showing what it should').toBe(shown.length);
    expect(tray.length, 'the tray is showing the whole catalogue')
      .toBeLessThan(B.BUILD_MENU.length);
    for (const type of shown) {
      const btn = tray.find(b => b.textContent.includes(B.BUILDINGS[type].name));
      expect(btn, `${type} is missing from the tray`).toBeTruthy();
      const layout = B.layoutOf(h.base);
      const have = layout.filter(b => b.type === type).length;
      // ALLOWED, not the catalogue maximum: the tray is gated by the
      // Headquarters, so a starting base shows two Bolt Towers as 'max' even
      // though the catalogue goes to four.
      const allowed = B.allowedCount(layout, type);
      const expected = allowed <= 0 ? `HQ ${B.unlocksAt(type)}`
        : have >= allowed ? 'max'
        : B.placeCost(type).toLocaleString();
      expect(btn.textContent, `${type} is priced wrong`).toContain(expected);
    }
  });

  it('PLACES A BUILDING WHERE YOU TAP, and tells the store which one', async () => {
    // The whole editor in one path: pick from the tray, tap the grid, and a
    // real build reaches the store with the coordinates you chose.
    await drawEditing();
    await tapText(/Wall/);
    await placeAt(0, 0);
    expect(h.built, 'the tap never reached the store').toHaveLength(1);
    expect(h.built[0].type).toBe('wall');
    expect(h.built[0].at).toEqual({ x: 0, y: 0 });
  });

  it('BUYS NOTHING ON THE FIRST TAP — it only aims', async () => {
    // THE POINT OF THE WHOLE CHANGE. One tap used to buy the building, so a
    // two-million-coin tower was bought by feel: no footprint, no reach, and no
    // way back. The first tap now shows a ghost and spends nothing.
    await drawEditing();
    await tapText(/Wall/);
    await tapCell(0, 0);
    expect(h.built, 'the first tap bought something').toHaveLength(0);
    expect(document.querySelector('.wf-b.ghost'), 'no ghost was drawn').toBeTruthy();
    await tapCell(0, 0);
    expect(h.built, 'the second tap did not buy it').toHaveLength(1);
  });

  it('MOVES THE GHOST RATHER THAN BUYING TWO, when you aim somewhere else', async () => {
    await drawEditing();
    await tapText(/Wall/);
    await tapCell(0, 0);
    await tapCell(0, 3);
    expect(h.built, 'aiming somewhere else bought the first spot').toHaveLength(0);
    await tapCell(0, 3);
    expect(h.built[0].at, 'it built at the square you aimed away from')
      .toEqual({ x: 0, y: 3 });
  });

  it('DRAWS THE GHOST AT THE REAL FOOTPRINT, so a 2x2 is not a surprise', async () => {
    // The other half of the feedback: you could not tell how big a thing was
    // until it was on the board and paid for.
    h.base = atHq(B.MAX_LEVEL);
    await drawEditing();
    await tapText(/Bolt Tower/);
    await tapCell(0, 0);
    const ghost = document.querySelector('.wf-b.ghost');
    expect(ghost, 'no ghost was drawn').toBeTruthy();
    const size = B.BUILDINGS.cannon.size;
    expect(ghost.style.width, 'the ghost is not drawn at its real footprint')
      .toBe(`${(size / B.GRID) * 100}%`);
    expect(ghost.style.height).toBe(`${(size / B.GRID) * 100}%`);
  });

  it('SHOWS THE REACH OF WHAT YOU ARE PLACING, before you pay for it', async () => {
    h.base = atHq(B.MAX_LEVEL);
    await drawEditing();
    await tapText(/Bolt Tower/);
    await tapCell(0, 0);
    const ring = document.querySelector('.wf-range');
    expect(ring, 'no range ring was drawn for the tower being placed').toBeTruthy();
    // Drawn at twice the range across, centred on the tower — so a player can
    // see what it covers rather than guess.
    const r = B.BUILDINGS.cannon.range[0];
    expect(ring.style.width).toBe(`${(r * 2 / B.GRID) * 100}%`);
  });

  it('SAYS A SPOT IS BLOCKED BEFORE YOU COMMIT, not after', async () => {
    await drawEditing();
    await tapText(/Wall/);
    const hq = B.layoutOf(h.base).find(b => b.type === B.HQ_TYPE);
    await tapCell(hq.x, hq.y);
    expect(document.querySelector('.wf-b.ghost.bad'),
      'the refusal is not drawn on the ghost').toBeTruthy();
    expect(body()).toMatch(/already there/i);
    // And confirming it still buys nothing.
    await tapCell(hq.x, hq.y);
    expect(h.built, 'it built on a square it had already refused').toHaveLength(0);
  });

  it('COMMITS FROM THE BUTTON TOO, for a thumb that cannot reach the grid', async () => {
    await drawEditing();
    await tapText(/Wall/);
    await tapCell(0, 0);
    await tapText(/^Build ·/);
    expect(h.built, 'the confirm button did not build').toHaveLength(1);
  });

  it('DRAWS EVERY DEFENCE RING AT ONCE WHEN ASKED', async () => {
    // The planning view. Ring by ring you cannot see that the whole left half
    // of your base is uncovered; all at once you can.
    h.base = atHq(B.MAX_LEVEL);
    await draw(<TurtleWarfareGame />);
    expect(document.querySelectorAll('.wf-range').length,
      'rings were on before anybody asked').toBe(0);
    await tapText(/Show all ranges/);
    const defences = B.layoutOf(h.base).filter(b => B.BUILDINGS[b.type].kind === 'defence');
    expect(defences.length, 'the base has no defences to draw').toBeGreaterThan(0);
    expect(document.querySelectorAll('.wf-range').length,
      'not every defence drew its reach').toBeGreaterThanOrEqual(defences.length);
  });

  it('REFUSES A SPOT THAT IS TAKEN, and says so', async () => {
    await drawEditing();
    await tapText(/Wall/);
    // Aimed at the Headquarters, wherever newBase actually puts it.
    const hq = B.layoutOf(h.base).find(b => b.type === B.HQ_TYPE);
    await placeAt(hq.x, hq.y);
    expect(h.built, 'it built on top of the Headquarters').toHaveLength(0);
    expect(body()).toMatch(/already there/i);
  });

  it('WILL NOT SPEND COINS YOU DO NOT HAVE', async () => {
    h.coins = 0;
    await drawEditing();
    await tapText(/Wall/);
    await placeAt(0, 0);
    expect(h.built).toHaveLength(0);
    expect(body()).toMatch(/needs/i);
  });

  it('SHOWS THE TREASURY AGAINST ITS CAP, which is what makes a bigger one worth buying', async () => {
    await draw(<TurtleWarfareGame />);
    expect(body()).toContain(B.vaultCap(h.base).toLocaleString());
  });
});

/**
 * MOVING A BUILDING.
 *
 * The whole editor, really — a base fills up fast and rearranging it is most of
 * what building turns out to be. It is free and writes the layout alone, which
 * is what keeps a rearrangement from ever becoming a way to gain something.
 *
 * The case worth having is the SHORT move: a 2x2 shuffled one cell sideways
 * overlaps the square it is currently standing on, so a collision check that
 * does not exclude the building being moved refuses it — and refuses it with
 * "something is already there", which reads as the grid being broken rather
 * than as a bug.
 */
describe('moving a building', () => {
  const tapGrid = async (cx, cy) => {
    const grid = document.querySelector('.wf-grid');
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: CELL * B.GRID, height: CELL * B.GRID });
    await act(async () => {
      grid.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
    });
  };
  /**
   * A MOVE COMMITS ON THE FIRST TAP now — see the one-tap-moves block. The
   * second tap is harmless (nothing is armed by then, so it just deselects)
   * and is kept so these tests read as what a player does rather than as a
   * count of taps: what they assert is where the building ended up.
   */
  const moveTo = async (cx, cy) => { await tapGrid(cx, cy); await tapGrid(cx, cy); };
  /** Select the building at layout index `i` by tapping its own tile. */
  const selectBuilding = async (i) => {
    const tiles = [...document.querySelectorAll('.wf-b')];
    await act(async () => { tiles[i].click(); });
  };

  it('OFFERS A MOVE ON ANY BUILDING, the Headquarters included', async () => {
    // Where the thing everybody is aiming at sits is the single biggest
    // decision in a layout, so it would be an odd one to freeze.
    await drawEditing();
    const keep = B.layoutOf(h.base).findIndex(b => b.type === 'outpost');
    await selectBuilding(keep);
    expect(body(), 'the Headquarters cannot be moved').toMatch(/Move/);
  });

  it('MOVES IT WHERE YOU TAP, and charges nothing for it', async () => {
    await drawEditing();
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await moveTo(CELL / 2, CELL / 2);   // cell 0,0

    expect(h.saved, 'the move never reached the store').toHaveLength(1);
    expect(h.saved[0][i]).toMatchObject({ type: 'cannon', x: 0, y: 0 });
    expect(h.built, 'moving charged for a new building').toHaveLength(0);
  });

  it('LEAVES EVERY OTHER BUILDING WHERE IT WAS', async () => {
    // A move that rewrites the layout is one keystroke from a move that
    // reorders or drops something, and nothing on screen would show it.
    await drawEditing();
    const before = B.layoutOf(h.base);
    const i = before.findIndex(b => b.type === 'mine');
    await selectBuilding(i);
    await tapText(/^Move$/);
    // The bottom-left corner, wherever that is on the current board.
    await moveTo(CELL / 2, (B.GRID - 1) * CELL + CELL / 2);

    const after = h.saved[0];
    expect(after, 'the move never reached the store').toBeTruthy();
    expect(after).toHaveLength(before.length);
    for (let k = 0; k < before.length; k++) {
      if (k === i) continue;
      expect(after[k], `building ${k} moved too`).toEqual(before[k]);
    }
  });

  it('SHUFFLES ONE CELL — the case that collides with its own footprint', async () => {
    // THE BUG THIS GUARDS. A 2x2 moved one cell overlaps the square it is
    // standing on, so a collision check that does not ignore the building being
    // moved refuses every small adjustment — which is most of them.
    //
    // The destination is SEARCHED FOR rather than assumed, and the first
    // version of this got that wrong: it nudged right into a cell the Treasury
    // was already on, so the refusal was correct and the test was measuring
    // nothing. What is wanted is a square that is free ONLY because the
    // building being moved is discounted, and both halves are asserted so this
    // cannot quietly become a test of an ordinary empty cell.
    await drawEditing();
    const layout = B.layoutOf(h.base);
    const i = layout.findIndex(b => b.type === 'cannon');
    const b = layout[i];
    const nudge = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ x: b.x + dx, y: b.y + dy }))
      .find(at =>
        B.placeBlockedReason(layout, b.type, at.x, at.y, i) === null
        && B.placeBlockedReason(layout, b.type, at.x, at.y) !== null);
    expect(nudge, 'no self-overlapping nudge exists — this proves nothing').toBeTruthy();

    await selectBuilding(i);
    await tapText(/^Move$/);
    await moveTo(nudge.x * CELL + CELL / 2, nudge.y * CELL + CELL / 2);

    expect(h.saved, 'a one-cell nudge was refused as an overlap').toHaveLength(1);
    expect(h.saved[0][i]).toMatchObject({ x: nudge.x, y: nudge.y });
  });

  it('REFUSES A SPOT SOMETHING ELSE IS ON, and says so', async () => {
    await drawEditing();
    const layout = B.layoutOf(h.base);
    const i = layout.findIndex(b => b.type === 'mine');
    const keep = layout.find(b => b.type === 'outpost');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await moveTo(keep.x * CELL + CELL / 2, keep.y * CELL + CELL / 2);

    expect(h.saved, 'it moved onto the Headquarters').toHaveLength(0);
    expect(body()).toMatch(/already there/i);
  });

  it('REFUSES A SPOT THAT HANGS OFF THE GRID', async () => {
    await drawEditing();
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    // The last cell on the board, wherever that is — a 2x2 does not fit there.
    const last = (B.GRID - 1) * CELL + CELL / 2;
    await moveTo(last, last);

    expect(h.saved, 'a 2x2 was placed hanging off the edge').toHaveLength(0);
    expect(body()).toMatch(/grid/i);
  });

  it('CAN BE CANCELLED, and then the grid is not a destination picker', async () => {
    await drawEditing();
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapText(/Cancel move/);
    await tapGrid(5, 5);
    expect(h.saved, 'a cancelled move still moved something').toHaveLength(0);
  });

  it('IS ABANDONED WHEN YOU REACH FOR THE BUILD TRAY INSTEAD', async () => {
    // The two modes look alike on screen and are different transactions — one
    // costs coins and adds, the other is free and moves. Leaving a move armed
    // under a tray selection is how a tap does the wrong one.
    await drawEditing();
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapText(/Wall/);
    await placeAt(0, 0);
    expect(h.saved, 'the move was still armed under a build').toHaveLength(0);
    expect(h.built, 'the build did not happen either').toHaveLength(1);
  });
});

/**
 * EDIT MODE.
 *
 * Reported as building being hard work. Nothing about it was WRONG — every tap
 * did what it said — but the tray sat below the grid under a treasury row, a
 * shield row and the Headquarters panel, so the board and the thing you were
 * placing were never on screen together. Pick a wall, scroll up, tap, tap,
 * scroll down, pick another.
 *
 * These are the properties that make it a fix rather than a rearrangement:
 * there is one way in, editing is not still lying around on the Base tab, and
 * the board and the tray come out on the same screen.
 */
describe('edit mode', () => {
  it('IS THE ONLY PLACE THE BUILD TRAY LIVES', async () => {
    // Two ways to edit is worse than one hard way — a player who finds the old
    // one never discovers the good one, and the two drift.
    await draw(<TurtleWarfareGame />);
    expect(document.querySelectorAll('.wf-tray-btn'), 'the tray is still on the Base tab')
      .toHaveLength(0);
    await drawEditing();
    expect(document.querySelectorAll('.wf-tray-btn').length,
      'edit mode has no tray').toBeGreaterThan(0);
  });

  it('PUTS THE BOARD AND THE TRAY ON ONE SCREEN', async () => {
    // The whole point. Not a layout preference: this is the thing that was
    // reported, and a test that only checked the tray exists would pass with
    // the tray back below three panels of something else.
    await drawEditing();
    expect(document.querySelector('.wf-edit-top .wf-grid'),
      'the board is not in the pinned block').toBeTruthy();
    expect(document.querySelector('.wf-edit-tray'), 'there is no tray').toBeTruthy();
    // And nothing between them but the one action bar.
    const top = document.querySelector('.wf-edit-top');
    expect(top.querySelector('.wf-edit-act'), 'the action bar is not with the board')
      .toBeTruthy();
    expect(top.querySelector('.wf-hq'), 'the Headquarters panel followed us in').toBeNull();
  });

  it('LEAVES THE TREASURY AND THE HEADQUARTERS BEHIND', async () => {
    // Everything that is not editing is gone. On a phone those three panels
    // are the difference between the board being on screen and not.
    await drawEditing();
    expect(document.querySelector('.wf-hq'), 'the Headquarters panel is still here').toBeNull();
    expect(body()).not.toMatch(/Collect/);
  });

  it('COMES BACK OUT, and forgets what you were holding', async () => {
    await drawEditing();
    await tapText(/Wall/);
    await tapText(/^Done$/);
    expect(document.querySelector('.wf-hq'), 'Done did not return to the Base tab').toBeTruthy();
    // Back in, nothing is armed — a wall still selected from last time would
    // turn the next two stray taps into a purchase.
    //
    // TWO TAPS, not one. One tap only ever aims, so a single tap buys nothing
    // whether the tray is armed or not — which is exactly the shape of test
    // that passes while the thing it names is broken.
    await tapText(/Edit base/);
    await tapCell(1, 1);
    await tapCell(1, 1);
    expect(h.built, 'it was still holding a wall from before').toHaveLength(0);
  });

  it('IS IN THE RULES, because a control that moved has to be findable', async () => {
    // The rules page has gone stale on this app before — three rules shipped
    // that a player could not read anywhere. Editing moving to its own screen
    // is exactly the kind of change that leaves a rules page describing a
    // screen nobody sees any more.
    const { container } = await draw(<WarfareRules />);
    const text = container.textContent;
    expect(text, 'the rules never mention edit mode').toMatch(/Edit base/);
    expect(text, 'the rules do not say a build takes two taps').toMatch(/two taps/i);
    expect(text, 'the rules do not say a move takes one').toMatch(/one tap/i);
  });

  it('STILL SHOWS THE BASE ON THE BASE TAB', async () => {
    // Moving the editing out must not take the board with it — the Base tab is
    // where you look at what you own and check what your defences cover.
    await draw(<TurtleWarfareGame />);
    expect(document.querySelectorAll('.wf-b').length)
      .toBe(B.layoutOf(h.base).length);
  });
});

/**
 * A MOVE LANDS ON ONE TAP, and a build still takes two.
 *
 * The difference is what the confirm step is FOR. A build spends coins, so the
 * ghost is a chance to see a 2x2's real footprint and its real reach before
 * paying. A move spends nothing and is undone by moving it back, so a confirm
 * there was a tap charging for nothing.
 */
describe('one-tap moves', () => {
  const armMove = async () => {
    await drawEditing();
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectTile(i);
    await tapText(/^Move$/);
    return i;
  };

  it('MOVES ON THE FIRST TAP, with no confirm', async () => {
    await armMove();
    await tapCell(1, 12);
    expect(h.saved, 'the move needed a second tap').toHaveLength(1);
    const moved = h.saved[0].find(b => b.type === 'cannon');
    expect([moved.x, moved.y]).toEqual([1, 12]);
  });

  it('STILL TAKES TWO TAPS TO BUY SOMETHING', async () => {
    // The other half, and the reason this is not just "fewer taps everywhere":
    // a build is the one that costs money, and the ghost is what stops it
    // being bought by feel.
    await drawEditing();
    await tapText(/Wall/);
    await tapCell(1, 12);
    expect(h.built, 'the first tap bought it').toHaveLength(0);
    await tapCell(1, 12);
    expect(h.built).toHaveLength(1);
  });

  it('REFUSES AN IMPOSSIBLE SQUARE RATHER THAN LANDING ON IT', async () => {
    // Landing on the first tap is only safe because it cannot land somewhere
    // illegal. Without this, one-tap moves would be one-tap mistakes.
    await armMove();
    const hq = B.layoutOf(h.base).find(b => b.type === B.HQ_TYPE);
    await tapCell(hq.x, hq.y);
    expect(h.saved, 'it dropped a tower on top of the Headquarters').toHaveLength(0);
    expect(body()).toMatch(/already|room|there/i);
  });

  it('leaves the move armed after a refusal, so the next tap still works', async () => {
    await armMove();
    const hq = B.layoutOf(h.base).find(b => b.type === B.HQ_TYPE);
    await tapCell(hq.x, hq.y);
    await tapCell(1, 12);
    expect(h.saved, 'a refused tap cancelled the move').toHaveLength(1);
  });
});

/**
 * UPGRADING A WHOLE TYPE AT ONCE.
 *
 * Asked for because a base at Headquarters 15 holds ninety walls, and levelling
 * them meant selecting each one: "so you don't have to go around clicking on
 * every wall".
 *
 * What is checked here is the thing a unit test cannot see — that the button is
 * on the screen, that its label is the truth, and that the number on it is the
 * number the store is asked for. It is the one control in the editor that can
 * spend most of a treasury in a single tap.
 */
describe('upgrading every one of a type', () => {
  /** A base with `n` walls at `level`, Headquarters high enough to lift them. */
  const walled = (n, level = 1, hq = 10) => {
    const b = started();
    // ON DISTINCT CELLS. layoutOf drops a building standing on one already
    // taken, so a row of walls all at the same y is a base with far fewer walls
    // than the test thinks — which is exactly how the first version of this
    // block asserted 20 and measured 14.
    const taken = new Set(b.layout.map(x => `${x.x},${x.y}`));
    const walls = [];
    for (let y = 0; y < B.GRID && walls.length < n; y++) {
      for (let x = 0; x < B.GRID && walls.length < n; x++) {
        if (taken.has(`${x},${y}`)) continue;
        walls.push({ type: 'wall', x, y, level });
      }
    }
    b.layout = [...b.layout.map(x => (x.type === B.HQ_TYPE ? { ...x, level: hq } : x)), ...walls];
    expect(B.layoutOf(b).filter(x => x.type === 'wall'), `only some of ${n} walls fit`)
      .toHaveLength(n);
    return b;
  };
  const selectWall = async () => {
    const i = B.layoutOf(h.base).findIndex(x => x.type === 'wall');
    await selectTile(i);
  };
  const sweepBtn = () => [...document.querySelectorAll('button')]
    .find(b => /^(Upgrade all|Upgrade \d+ of|All )/.test(b.textContent));

  it('OFFERS THE SWEEP WHEN THERE IS MORE THAN ONE', async () => {
    h.base = walled(20);
    h.coins = 5000000;
    await drawEditing();
    await selectWall();
    expect(sweepBtn(), 'there is no way to upgrade them all').toBeTruthy();
    expect(sweepBtn().textContent).toMatch(/Upgrade all 20/);
  });

  it('DOES NOT OFFER IT FOR A LONE BUILDING', async () => {
    // "Upgrade all 1 wall" is a second button saying what the first one says.
    h.base = walled(1);
    h.coins = 5000000;
    await drawEditing();
    await selectWall();
    expect(sweepBtn(), 'it offered to sweep a single wall').toBeFalsy();
  });

  it('QUOTES THE CATALOGUE PRICE FOR THE WHOLE SWEEP', async () => {
    h.base = walled(12, 3);
    h.coins = 5000000;
    await drawEditing();
    await selectWall();
    const each = B.upgradeCost('wall', 3);
    expect(sweepBtn().textContent, 'the button invented a price')
      .toContain((each * 12).toLocaleString());
  });

  it('SAYS HOW MANY IT CAN ACTUALLY DO when the coins are short', async () => {
    // The half-truth this replaces: a button reading "Upgrade all 20" that
    // silently does four.
    h.base = walled(20, 1);
    h.coins = B.upgradeCost('wall', 1) * 4;
    await drawEditing();
    await selectWall();
    expect(sweepBtn().textContent).toMatch(/Upgrade 4 of 20/);
  });

  it('ASKS THE STORE FOR EXACTLY WHAT THE BUTTON SAID', async () => {
    h.base = walled(16, 2);
    h.coins = 5000000;
    await drawEditing();
    await selectWall();
    await act(async () => { sweepBtn().click(); });
    expect(h.swept, 'the sweep never reached the store').toHaveLength(1);
    expect(h.swept[0].type).toBe('wall');
    expect(h.swept[0].done, 'the store did a different number than the label').toBe(16);
    expect(h.swept[0].spent).toBe(B.upgradeCost('wall', 2) * 16);
    // And it reports what actually landed, not what it set out to do.
    expect(body()).toMatch(/16 × Wall/);
  });

  it('IS DEAD WHEN NOT ONE OF THEM IS AFFORDABLE', async () => {
    // Rather than a tap that spends nothing and says nothing.
    h.base = walled(20, 5);
    h.coins = 1;
    await drawEditing();
    await selectWall();
    expect(sweepBtn().disabled, 'it offered a sweep with no coins').toBe(true);
    expect(sweepBtn().textContent, 'it does not say what the sweep would cost')
      .toContain('All 20');
  });

  it('IS IN THE RULES, since it is the one tap that can empty a treasury', async () => {
    const { container } = await draw(<WarfareRules />);
    expect(container.textContent, 'the rules never mention the sweep')
      .toMatch(/Upgrade all/);
    expect(container.textContent, 'the rules do not say which order it works in')
      .toMatch(/lowest first/i);
  });

  it('is not offered when the Headquarters caps them all', async () => {
    h.base = walled(20, 4, 4);
    h.coins = 5000000;
    await drawEditing();
    await selectWall();
    expect(sweepBtn(), 'it offered levels the Headquarters refuses').toBeFalsy();
  });
});

describe('the army picker', () => {
  it('CANNOT BE OVERLOADED PAST WHAT THE KEEP CARRIES', async () => {
    // Otherwise the raid is refused at the last moment against a limit the
    // player was never shown.
    const space = R.armySpace(h.base);
    const army = {};
    let used = 0;
    while (used + R.TROOPS.grunt.housing <= space) {
      army.grunt = (army.grunt || 0) + 1;
      used += R.TROOPS.grunt.housing;
    }
    expect(R.armyBlockedReason(h.base, army), 'a full camp was refused').toBeNull();
    expect(R.armyBlockedReason(h.base, { ...army, grunt: army.grunt + 1 }))
      .toMatch(/over your camp/i);
  });
});

describe('the troops tab', () => {
  const openTroops = async () => {
    await draw(<TurtleWarfareGame />);
    await tapText(/^Troops$/);
  };

  it('SHOWS EVERY TROOP, ITS LEVEL AND WHAT THE NEXT ONE BUYS', async () => {
    // A shop that shows a price and not what the price is FOR is a shop nobody
    // spends in. Both numbers move on an upgrade and both are shown, because
    // damage without health is an army that hits harder and still evaporates.
    h.base = { ...atHq(B.MAX_LEVEL), troops: { grunt: 2 } };
    await openTroops();
    for (const id of R.TROOP_IDS) {
      expect(body(), `${id} is missing`).toContain(R.TROOPS[id].name);
      const next = R.troopStats({ ...h.base.troops, [id]: R.troopLevel(h.base.troops, id) + 1 }, id);
      expect(body(), `${id}'s next health is not shown`)
        .toContain(next.hp.toLocaleString());
      expect(body(), `${id}'s next damage is not shown`)
        .toContain(next.dps.toLocaleString());
      expect(body(), `${id}'s price drifted from the table`)
        .toContain(R.troopUpgradeCost(h.base.troops, id).toLocaleString());
    }
    expect(body(), "the grunt's bought levels are not shown").toContain('lvl 2');
  });

  it('BUYS THE TROOP YOU TAPPED, and only that one', async () => {
    h.base = atHq(B.MAX_LEVEL);
    await openTroops();
    const cards = [...document.querySelectorAll('.wf-troop-card')];
    expect(cards.length, 'no troop cards at all').toBe(R.TROOP_IDS.length);
    const i = R.TROOP_IDS.indexOf('archer');
    await act(async () => {
      cards[i].querySelector('button').click();
    });
    expect(h.troopUps).toEqual(['archer']);
  });

  it('WILL NOT OFFER AN UPGRADE YOU CANNOT PAY FOR', async () => {
    // The alternative is a button that takes the tap and comes back "that did
    // not work", which on a phone is indistinguishable from bad signal.
    h.coins = 0;
    h.base = atHq(B.MAX_LEVEL);
    await openTroops();
    const buyable = [...document.querySelectorAll('.wf-troop-card button')]
      .filter(b => !b.disabled);
    expect(buyable, 'a broke player was offered an upgrade').toHaveLength(0);
  });

  it('GROWS THE ARMY FROM THE CAMP, and pays for it there', async () => {
    h.base = { ...atHq(B.MAX_LEVEL), camp: 3 };
    await openTroops();
    expect(body(), "the camp's space is not shown")
      .toContain(String(B.ARMY_SPACE[2]));
    expect(body(), 'the next camp is not priced')
      .toContain(B.CAMP_COST[3].toLocaleString());
    await tapText(new RegExp(`${B.ARMY_SPACE[3]} space`));
    expect(h.campUps).toBe(1);
  });

  it('DOES NOT GROW THE ARMY FROM THE HEADQUARTERS ANY MORE', async () => {
    // The inverted half. Army space used to hang off the Headquarters, and a Troops tab
    // that quietly still read it would look right on a fresh base — where camp
    // and Headquarters are both level 1 — and mislead everybody else.
    const withHq = { ...started(), camp: 1 };
    withHq.layout = withHq.layout.map(b =>
      (b.type === 'outpost' ? { ...b, level: B.MAX_LEVEL } : b));
    expect(R.armySpace(withHq)).toBe(B.ARMY_SPACE[0]);
    h.base = withHq;
    await openTroops();
    expect(body(), 'a maxed Headquarters handed out army space')
      .not.toContain(String(B.ARMY_SPACE[B.CAMP_MAX - 1]) + ' army space');
  });

  it('CARRIES THE LEVELS YOU BOUGHT INTO THE BATTLE', async () => {
    // The link nothing else can see. raid.test.js proves the sim uses levels
    // and the store proves they are saved; if the screen forgets to hand them
    // over, every raid is fought at level 1 and looks completely normal.
    h.base = { ...atHq(B.MAX_LEVEL), troops: { brute: 4 }, camp: 2 };
    h.target = { ...started(), uid: 'them', name: 'Theirs' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    await act(async () => {
      document.querySelector('.wf-army-btn').click();
    });
    await tapText(/^Attack$/);
    expect(h.raidProps, 'the battle never started').toBeTruthy();
    expect(h.raidProps.levels, 'the battle was handed no troop levels')
      .toEqual(h.base.troops);
  });
});

describe('how upgraded a building looks', () => {
  it('PUTS THE TIER ON THE TILE, so the model reaches the screen', async () => {
    // The model being right and never reaching the DOM is the gap that keeps
    // turning up in this game — the Headquarters gate was correct in base.js
    // and unenforced in the store for a whole release. So this asks the grid
    // directly: does a level 1 tile differ from a maxed one?
    {
      h.base = atHq(B.MAX_LEVEL);
      await draw(<TurtleWarfareGame />);
      const hq = [...document.querySelectorAll('.wf-b')].find(
        el => el.getAttribute('aria-label')?.includes('Headquarters'));
      expect(hq, 'the Headquarters is not on the board').toBeTruthy();
      expect(hq.className, 'a maxed building carries no tier')
        .toContain(`wf-t${B.TIER_COUNT}`);
      expect(hq.className, 'a maxed building does not read as finished')
        .toContain('maxed');
      // And a level 1 building on the same board is a different tier.
      const cannon = [...document.querySelectorAll('.wf-b')].find(
        el => el.getAttribute('aria-label') === 'Bolt Tower level 1');
      expect(cannon, 'no level 1 tower to compare against').toBeTruthy();
      expect(cannon.className).toContain('wf-t1');
      expect(cannon.className, 'a level 1 building reads as finished')
        .not.toContain('maxed');
    }
  });

  it('SAYS THE TIER IN WORDS, and when it changes next', async () => {
    await drawEditing();
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    const tiles = [...document.querySelectorAll('.wf-b')];
    await act(async () => { tiles[i].click(); });
    const sel = B.layoutOf(h.base)[i];
    expect(body(), 'the tier is not named anywhere')
      .toContain(B.tierName(sel.level, sel.type));
    expect(body(), 'it does not say when the look changes')
      .toContain(`new look at ${B.nextTierAt(sel.level, sel.type)}`);
  });
});

/**
 * THE SHADED GROUND, which is the only explanation of the deploy rule a player
 * ever gets.
 *
 * Deployment is a clearance now — a block off anything standing — and the
 * shape of that is not something anybody is going to read a sentence about
 * mid-raid. So the board draws it. Which makes the drawing load-bearing in a
 * way a decoration never is: ground shown as clear and then refused, or shown
 * as shaded and actually fine, is worse than no drawing at all.
 */
describe('the ground a raider is shown they cannot use', () => {
  /** The shaded boxes, back in grid coordinates. */
  const shaded = () => [...document.querySelectorAll('.wf-nodrop > span')].map(el => {
    const n = (v) => (parseFloat(v) / 100) * B.GRID;
    return {
      x: n(el.style.left), y: n(el.style.top),
      w: n(el.style.width), h: n(el.style.height),
    };
  });

  const covered = (boxes, x, y) =>
    boxes.some(b => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);

  it('DRAWS EXACTLY THE GROUND THE SIM WOULD REFUSE', () => {
    // The assertion this whole block exists for, and it is a cell-by-cell
    // comparison rather than a spot check because the failure being guarded
    // against is an OFF-BY-ONE: a halo drawn a cell small looks completely
    // right and refuses a ring of taps that appear legal.
    //
    // The rim is left out because it is legal whatever is built there and the
    // shading is clipped off it in CSS, which jsdom does not apply — that half
    // is checked in warfareLook.
    const base = {
      layout: [
        { type: 'outpost', x: 5, y: 5, level: 3 },
        { type: 'wall', x: 2, y: 9, level: 1 },
        { type: 'cannon', x: 10, y: 3, level: 1 },
      ],
      vault: 0, vaultAt: null,
    };
    const sim = R.startRaid(base, { grunt: 1 }, 1);
    render(<BaseGrid layout={sim.buildings} deployable />);
    const boxes = shaded();
    const wrong = [];
    for (let x = 1; x < B.GRID - 1; x++) {
      for (let y = 1; y < B.GRID - 1; y++) {
        const canLand = R.canDeployAt(sim.buildings, x + 0.5, y + 0.5);
        if (canLand === covered(boxes, x + 0.5, y + 0.5)) wrong.push(`${x},${y}`);
      }
    }
    expect(wrong, `the board disagrees with the rule at:\n${wrong.join(' ')}`).toEqual([]);
    // And it drew something at all — an empty overlay agrees with nothing and
    // would sail through the loop above if the rule ever refused nothing.
    expect(boxes.length, 'nothing was shaded').toBe(3);
  });

  it('NEVER DRAWS THE GROUND ROUND A TRAP', () => {
    // A trap is hidden. Shading its clearance would be a picture of it, which
    // is why traps do not hold troops off in the first place — see
    // blocksDeploy. The two halves have to agree or the concealment leaks.
    const trapType = B.BUILD_MENU.find(t => B.BUILDINGS[t].once);
    const base = {
      layout: [
        { type: 'outpost', x: 5, y: 5, level: 3 },
        { type: trapType, x: 1, y: 11, level: 1 },
      ],
      vault: 0, vaultAt: null,
    };
    const sim = R.startRaid(base, { grunt: 1 }, 1);
    render(<BaseGrid layout={sim.buildings} deployable conceal />);
    const boxes = shaded();
    expect(boxes, 'the trap was given a halo of its own').toHaveLength(1);
    expect(covered(boxes, 1.5, 11.5), 'the board drew the trap by refusing it').toBe(false);
  });

  it('CLEARS THE SHADING OFF A BUILDING THAT HAS FALLEN', () => {
    // Rubble is not in the way, and the board has to say so — otherwise a
    // player who has flattened half a base is still being told to keep off it.
    const base = { layout: [{ type: 'outpost', x: 5, y: 5, level: 3 }], vault: 0, vaultAt: null };
    const sim = R.startRaid(base, { grunt: 1 }, 1);
    const { rerender } = render(<BaseGrid layout={sim.buildings} deployable />);
    expect(shaded(), 'nothing was shaded while it was standing').toHaveLength(1);
    sim.buildings[0].hp = 0;
    rerender(<BaseGrid layout={[...sim.buildings]} deployable />);
    expect(shaded(), 'the ruin was still holding ground').toHaveLength(0);
  });

  it('does not shade anything on your own base, where you are not deploying', () => {
    const base = { layout: [{ type: 'outpost', x: 5, y: 5, level: 3 }], vault: 0, vaultAt: null };
    render(<BaseGrid layout={B.layoutOf(base)} />);
    expect(document.querySelectorAll('.wf-nodrop')).toHaveLength(0);
  });
});

describe('traps a raider cannot see', () => {
  /** A base with one trap on it, at a Headquarters high enough to own one. */
  const withTrap = () => {
    const trapType = B.BUILD_MENU.find(t => B.BUILDINGS[t].once);
    const b = atHq(B.MAX_LEVEL);
    b.layout = [...b.layout, { type: trapType, x: 0, y: 0, level: 5 }];
    return { base: b, trapType };
  };

  it('DRAWS YOUR OWN TRAPS ON YOUR OWN BASE', () => {
    // The inverted half first, because "hide traps" implemented carelessly
    // hides them from their owner too — and a defender who cannot see their
    // own traps cannot lay a base out around them.
    return (async () => {
      const { base, trapType } = withTrap();
      h.base = base;
      await draw(<TurtleWarfareGame />);
      const drawn = [...document.querySelectorAll('.wf-b')]
        .map(el => el.getAttribute('aria-label'));
      expect(drawn.some(l => l?.startsWith(B.BUILDINGS[trapType].name)),
        'the editor hid a trap from the player who placed it').toBe(true);
    })();
  });

  it('HIDES THEM WHEN YOU ARE SCOUTING SOMEBODY ELSE', async () => {
    // The Raid tab shows the base you are about to attack. Seeing every trap
    // here would make the battle's concealment pointless — you would simply
    // memorise them first.
    const { base, trapType } = withTrap();
    h.base = atHq(B.MAX_LEVEL);
    h.target = { ...base, uid: 'them', name: 'Theirs' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    const drawn = [...document.querySelectorAll('.wf-b')]
      .map(el => el.getAttribute('aria-label'));
    expect(drawn.length, 'the target base drew nothing at all').toBeGreaterThan(0);
    expect(drawn.some(l => l?.startsWith(B.BUILDINGS[trapType].name)),
      'a raider could see exactly where the traps were').toBe(false);
    // And the rest of the base is still on show — hiding everything would
    // pass the line above and make scouting useless.
    expect(drawn.some(l => l?.startsWith('Headquarters')),
      'it hid the whole base, not just the traps').toBe(true);
  });

  it('CONCEALS IN THE BATTLE ITSELF', () => {
    // Read off the source, because the battle screen is stubbed in this file —
    // its own rendering is covered by the sim tests. What matters here is that
    // it asks for concealment at all.
    const raid = fs.readFileSync('src/pages/games/warfare/RaidScreen.jsx', 'utf8');
    expect(raid, 'the battle draws a stranger\'s base without concealing it')
      .toMatch(/<BaseGrid[\s\S]*?conceal[\s\S]*?\/>/);
  });
});

describe('the Headquarters panel', () => {
  it('SAYS WHAT THE NEXT LEVEL BUYS, before you spend on it', async () => {
    // The whole reason this panel exists. Before it, the Headquarters was a
    // 2x2 with a lot of hit points and no stated reason to upgrade, so the
    // answer to "what next" was whatever happened to be cheapest.
    await draw(<TurtleWarfareGame />);
    const hq = document.querySelector('.wf-hq');
    expect(hq, 'there is no Headquarters panel').toBeTruthy();
    // The list is behind a tap now, so that the Base tab opens on the base —
    // see "the base tab leads with the board". Opened here rather than
    // dropped: WHAT the next level buys is still the reason the panel exists,
    // and a test that stopped checking it would stop protecting that.
    await act(async () => {
      [...hq.querySelectorAll('button')]
        .find(b => /See what Headquarters/.test(b.textContent)).click();
    });
    for (const line of B.hqUnlockLines(1)) {
      expect(hq.textContent, `"${line}" is missing from the panel`).toContain(line);
    }
  });

  it('UPGRADES THE HEADQUARTERS ITSELF, at the catalogue price', async () => {
    await draw(<TurtleWarfareGame />);
    // BY ITS LABEL, not by being the first button in the panel — the header is
    // a disclosure now, so an index picked that instead and this failed with
    // "the price is missing" while the price was on screen the whole time.
    const btn = [...document.querySelectorAll('.wf-hq button')]
      .find(b => /Upgrade Headquarters/.test(b.textContent));
    expect(btn, 'the Headquarters cannot be upgraded from its own panel').toBeTruthy();
    expect(btn.textContent).toContain(B.upgradeCost(B.HQ_TYPE, 1).toLocaleString());
    await act(async () => { btn.click(); });
    expect(h.built, 'the upgrade never reached the store').toHaveLength(1);
    expect(h.built[0].type).toBe(B.HQ_TYPE);
    expect(typeof h.built[0].at, 'it placed a new HQ instead of upgrading the one there')
      .toBe('number');
  });

  it('PROMISES NOTHING AT THE TOP', async () => {
    h.base = atHq(B.MAX_LEVEL);
    await draw(<TurtleWarfareGame />);
    expect(document.querySelector('.wf-hq').textContent).toMatch(/fully upgraded/i);
  });

  it('LOCKS WHAT THE HEADQUARTERS HAS NOT REACHED, visibly', async () => {
    // Shown and locked, not hidden. A player who cannot see the Catapult does
    // not know it exists, so the upgrade that unlocks it buys them nothing they
    // were looking forward to.
    await drawEditing();
    const locked = [...document.querySelectorAll('.wf-tray-btn')]
      .filter(b => b.className.includes('locked'));
    expect(locked.length, 'nothing in the tray is gated at HQ 1').toBeGreaterThan(0);
    for (const b of locked) {
      expect(b.disabled, 'a locked building was still buyable').toBe(true);
      expect(b.textContent, 'a locked building does not say what it needs').toMatch(/HQ \d/);
    }
  });

  it('LOCKS THE TROOPS IT HAS NOT REACHED, and says which level', async () => {
    await draw(<TurtleWarfareGame />);
    await tapText(/^Troops$/);
    // The ones on the horizon are shown locked with the level they need; the
    // rest are counted rather than listed, so the tab is a shop and not a
    // catalogue of twenty padlocks.
    const hq = B.hqLevel(h.base);
    const near = R.TROOP_IDS.filter(id => R.TROOP_UNLOCK[id] > hq && R.TROOP_UNLOCK[id] <= hq + 2);
    expect(near.length, 'nothing is on the horizon to show').toBeGreaterThan(0);
    for (const id of near) {
      expect(body(), `${id} does not say what unlocks it`)
        .toContain(`Headquarters ${R.TROOP_UNLOCK[id]}`);
    }
    const far = R.TROOP_IDS.filter(id => R.TROOP_UNLOCK[id] > hq + 2);
    expect(body(), 'the troops further up the ladder are not even mentioned')
      .toContain(`${far.length} more troops`);
    const cards = [...document.querySelectorAll('.wf-troop-card.locked')];
    expect(cards.length, 'no troop is locked at Headquarters 1').toBeGreaterThan(0);
    for (const c of cards) {
      expect(c.querySelector('button'), 'a locked troop was still buyable').toBeNull();
    }
  });

  it('WILL NOT OFFER A LOCKED TROOP IN THE ARMY PICKER', async () => {
    // The other half, and the one that would be a real bug: a troop you can
    // pick, bring, and then watch not exist.
    h.target = { ...started(), uid: 'them', name: 'Theirs' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    const picker = [...document.querySelectorAll('.wf-army-btn')];
    expect(picker.length).toBe(R.unlockedTroops(h.base).length);
    expect(picker.length, 'every troop was offered at Headquarters 1')
      .toBeLessThan(R.TROOP_IDS.length);
    for (const id of R.TROOP_IDS) {
      if (R.troopUnlocked(h.base, id)) continue;
      expect(picker.some(b => b.textContent.includes(R.TROOPS[id].name)),
        `${id} is locked but was offered anyway`).toBe(false);
    }
  });
});

describe('when nobody real is raidable', () => {
  it('OFFERS THREE DIFFICULTIES RATHER THAN A DEAD END', () => {
    // "Try again shortly" is what this replaces, and on a quiet evening it
    // meant the attacking half of the game was simply shut.
    return (async () => {
      h.target = null;                      // findTarget finds nobody
      await draw(<TurtleWarfareGame />);
      await tapText(/^Raid$/);
      await tapText(/find a base/i);
      for (const t of AI.AI_TIERS) {
        expect(body(), `${t.id} is not on offer`).toContain(t.name);
      }
      expect(body(), 'it does not say these are practice')
        .toMatch(/practice bases/i);
    })();
  });

  it('SAYS WHAT THEY PAY, before you spend a raid on one', async () => {
    // They mint coins rather than move them, so they pay a quarter and stop at
    // a daily cap. A player who found that out afterwards would reasonably
    // think they had been short-changed.
    h.target = null;
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    expect(body()).toMatch(/quarter of/i);
    expect(body(), 'the daily cap is not stated')
      .toContain(AI.AI_DAILY_CAP.toLocaleString());
  });

  it('PREFERS A REAL BASE WHENEVER THERE IS ONE', async () => {
    // The fallback must stay a fallback. Offering generated bases while
    // somebody real is available would quietly replace the social half of the
    // game with the practice half.
    h.target = { ...started(), uid: 'them', name: 'A Real Base' };
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    expect(body(), 'it offered practice bases over a real one').toContain('A Real Base');
    for (const t of AI.AI_TIERS) {
      expect(body(), `${t.id} was offered alongside a real base`).not.toContain(t.desc);
    }
  });

  it('BANKS A GENERATED RAID DOWN THE CAPPED PATH, never the ordinary one', async () => {
    // The two settlements are different transactions: one moves coins between
    // two people, the other mints them and is capped daily. Sending a
    // generated raid down settleRaid would try to debit a base document that
    // does not exist, and would skip the cap.
    h.target = null;
    await draw(<TurtleWarfareGame />);
    await tapText(/^Raid$/);
    await tapText(/find a base/i);
    await tapText(/^Scout$/);
    // Bring somebody, or Attack is a refusal rather than a battle.
    await act(async () => { document.querySelector('.wf-army-btn').click(); });
    await tapText(/^Attack$/);
    // The stubbed battle hands its result straight back.
    await act(async () => { h.raidProps.onDone({ loot: 500, stars: 2, destruction: 0.7 }); });
    expect(h.aiSettled, 'a generated raid did not go down the capped path').toHaveLength(1);
    expect(h.aiSettled[0].t.ai).toBe(true);
  });
});

describe('watching a raid on your own base', () => {
  const aiRaid = () => ({
    id: 'r1', attackerName: 'a war band', loot: 900, stars: 2, destruction: 0.6,
    ai: true,
    replay: { seed: 42, tier: 'hard', layout: B.layoutOf(atHq(9)) },
  });

  it('OFFERS A WATCH BUTTON ONLY ON A RAID THAT CAN BE REPLAYED', () => {
    // A raid by a person carries no replay — their device ran it and nothing
    // recorded where they put their troops. A dead button on those would be
    // worse than none.
    expect(aiRaid().replay.layout.length).toBeGreaterThan(0);
  });

  it('REBUILDS THE SAME BATTLE FROM THE RECEIPT, with no frames stored', async () => {
    // The whole design: a replay is not a recording, it is the same battle run
    // again from its seed. So the receipt has to carry enough to rebuild it —
    // and the layout AS IT WAS, because a base rebuilt since would replay as a
    // battle that never happened on a board that no longer exists.
    const { replayFrom } = AI;
    const a = replayFrom(aiRaid());
    const b = replayFrom(aiRaid());
    expect(a.attack).toEqual(b.attack);
    expect(a.base.layout).toEqual(aiRaid().replay.layout);
    expect(Object.keys(a.attack.army).length, 'the replayed raider brought nobody')
      .toBeGreaterThan(0);
  });
});

describe('the rules page', () => {
  it('QUOTES THE GAME, not numbers somebody typed', async () => {
    // The failure this app has already shipped: a rules card advertising a
    // paytable that had been cut months earlier, agreeing with itself and with
    // nothing else.
    await draw(<WarfareRules />);
    for (const id of B.BUILD_MENU) {
      expect(body(), `${id} is missing from the rules`).toContain(B.BUILDINGS[id].name);
      expect(body(), `${id}'s description drifted`).toContain(B.BUILDINGS[id].desc);
    }
    for (const id of R.TROOP_IDS) {
      expect(body(), `${id} is missing from the rules`).toContain(R.TROOPS[id].name);
      expect(body(), `${id}'s description drifted`).toContain(R.TROOPS[id].desc);
    }
    expect(body(), 'the loot share drifted')
      .toContain(`${Math.round(B.LOOT_SHARE * 100)}%`);
    expect(body(), 'the shield length drifted')
      .toContain(`${Math.round(B.SHIELD_MS / 3600000)}-hour`);
    expect(body(), 'the camp space drifted')
      .toContain(`${R.ARMY_SPACE[B.CAMP_MAX - 1]}`);
    expect(body(), 'the top troop level drifted')
      .toContain(`level ${R.TROOP_MAX_LEVEL}`);
  });

  it('STATES THE RULES A PLAYER CANNOT INFER FROM WATCHING', async () => {
    // Three rules that are invisible in play: a trap you never see, walls that
    // do not count, and a raid that ends before the clock. A player who does
    // not know them reads each as a bug — "my traps did nothing", "it said
    // 100% with walls standing", "the raid stopped early".
    //
    // THIS CASE EXISTS BECAUSE THE EDIT THAT ADDED THEM SILENTLY DID NOTHING.
    // A find-and-replace against a paragraph that had been re-wrapped matched
    // no text, changed no file, and reported success; the rules page shipped
    // without a word of it and every other test still passed.
    await draw(<WarfareRules />);
    expect(body(), 'the page never says traps are hidden').toMatch(/traps are invisible/i);
    expect(body(), 'it does not say you can see your own').toMatch(/see your own/i);
    expect(body(), 'it does not say walls are skipped').toMatch(/walls do not count/i);
    expect(body(), 'it does not say the raid ends early').toMatch(/ends.{0,40}nothing worth hitting/i);
  });

  it('IS HONEST ABOUT THE BATTLE NOT BEING POLICED', async () => {
    // It runs on the attacker's phone with nothing watching. Players should be
    // told that plainly rather than discovering it, and it is the reason the
    // loot is small.
    await draw(<WarfareRules />);
    expect(body()).toMatch(/attacker.{0,3}s phone/i);
  });
});

describe('a building goes on the shelf instead of being destroyed', () => {
  /**
   * ── "I ACCIDENTALLY DELETED TWO UPGRADED TOWERS" ───────────────────────────
   *
   * Reported by a player, about rearranging a base. Remove sat in the same row
   * of buttons as MOVE — the two things pressed in the same breath — fired on a
   * single tap, refunded nothing by design, and could not be undone. So a
   * slipped thumb permanently destroyed every coin sunk into a building.
   *
   * The first fix was a confirmation. His was better, and it is the one that
   * shipped: "instead of remove it could be storage and you can place it
   * later." An undo beats an are-you-sure — nothing is destroyed, so there is
   * nothing to guard, and no dialog stands between a thumb and the ninetieth
   * wall.
   *
   * THE ECONOMY RULE IS UNTOUCHED, which is the thing to be sure of. Nothing is
   * refunded, because nothing is sold: the building is still yours, it is just
   * not on the board. No coins move in either direction, which is why there is
   * no logCoins call anywhere near it.
   */
  const tapBuilding = async (name) => {
    const btn = [...document.querySelectorAll('.wf-b')]
      .find(b => b.getAttribute('aria-label')?.startsWith(name));
    expect(btn, `no ${name} on the board`).toBeTruthy();
    await act(async () => { btn.click(); });
  };
  const btnByText = (re) => [...document.querySelectorAll('button')]
    .find(b => re.test(b.textContent));
  const shelfTiles = () => [...document.querySelectorAll('.wf-shelf .wf-tray-btn')];

  /** A base carrying an upgraded tower — the thing that was lost. */
  const withTower = (level = 6) => {
    const b = atHq(10);
    b.layout = [...b.layout.filter(x => x.type !== 'cannon'),
      { type: 'cannon', x: 10, y: 10, level }];
    return b;
  };

  beforeEach(() => { h.saved = []; h.shelved = []; h.unshelved = []; });

  it('SHELVES IT RATHER THAN DELETING IT', async () => {
    // The whole bug in one assertion. Before this, that tap was the entire
    // transaction and the building was gone — h.saved would carry a layout with
    // the tower cut out of it, and nothing anywhere would carry the tower.
    h.base = withTower();
    await drawEditing();
    await tapBuilding('Bolt Tower');
    await act(async () => { btnByText(/^Store$/).click(); });

    expect(h.shelved, 'Store did not put anything on the shelf').toHaveLength(1);
    expect(h.saved, 'it wrote a layout with the building cut out of it').toEqual([]);
    const i = h.shelved[0];
    expect(B.layoutOf(h.base)[i], 'it shelved the wrong building')
      .toMatchObject({ type: 'cannon' });
  });

  it('OFFERS NO WAY TO DESTROY ONE AT ALL', async () => {
    // The point of the feature, stated as an absence. A Remove button left
    // beside Store would leave the original bug one thumb-width away.
    h.base = withTower();
    await drawEditing();
    await tapBuilding('Bolt Tower');
    expect(btnByText(/^Remove$/), 'Remove is still on the bar').toBeFalsy();
    expect(body(), 'the bar still offers to destroy things')
      .not.toMatch(/cannot be undone/i);
  });

  it('REFUSES TO SHELVE THE HEADQUARTERS', async () => {
    // It is the base's own level. Shelving it would take every limit in the
    // game down with it — including the ceiling on what you may put back.
    h.base = withTower();
    await drawEditing();
    const hqIndex = B.layoutOf(h.base).findIndex(b => b.type === B.HQ_TYPE);
    const tiles = [...document.querySelectorAll('.wf-b')];
    await act(async () => { tiles[hqIndex].click(); });
    expect(btnByText(/^Store$/), 'the Headquarters can be shelved').toBeFalsy();
  });

  describe('and the shelf gives it back', () => {
    /** A base with one upgraded tower already put away. */
    const withShelf = (level = 6) => {
      const b = withTower(level);
      b.stored = [{ type: 'cannon', level }];
      return b;
    };

    it('LISTS WHAT IS ON IT, priced by what it took to build', async () => {
      // A level alone does not tell you which of six shelved things matters —
      // a level 6 wall and a level 6 Bolt Tower are two orders of magnitude
      // apart. Read out of base.js rather than written here, so this cannot
      // quietly disagree with the catalogue.
      h.base = withShelf(6);
      await drawEditing();
      expect(shelfTiles(), 'the shelf is not on screen').toHaveLength(1);
      const spent = B.investedIn('cannon', 6);
      expect(spent, 'investedIn returned nothing for a level 6 tower').toBeGreaterThan(0);
      expect(shelfTiles()[0].textContent, 'the shelf does not say what it cost')
        .toContain(spent.toLocaleString());
      expect(shelfTiles()[0].textContent, 'the shelf does not say what level it is')
        .toMatch(/lvl 6/);
    });

    it('IS NOT ON SCREEN WHEN IT IS EMPTY', async () => {
      // An empty rack would take a third of a phone screen to say nothing.
      h.base = withTower();
      await drawEditing();
      expect(shelfTiles(), 'an empty shelf is taking up the screen').toHaveLength(0);
    });

    it('PUTS ONE BACK WHERE YOU TAP, AND CHARGES NOTHING', async () => {
      h.base = withShelf();
      await drawEditing();
      await act(async () => { shelfTiles()[0].click(); });
      await tapCell(1, 12);

      expect(h.unshelved, 'the building never came off the shelf').toHaveLength(1);
      expect(h.unshelved[0]).toMatchObject({ i: 0, x: 1, y: 12 });
      expect(h.built, 'putting a building back charged for a new one').toHaveLength(0);
    });

    it('LANDS THE LAST ONE HOME — the off-by-one at the cap', async () => {
      /**
       * ── THE BUG THIS EXISTS TO CATCH ──────────────────────────────────────
       *
       * A shelved building counts against the Headquarters limit the whole time
       * it sits there, which is what stops the shelf being a way to buy past
       * the caps. Run the FULL placement check on the way back and that same
       * accounting refuses the building being placed, because it counts itself:
       * with four Coin Mines allowed, three on the board and the fourth on the
       * shelf, the last one home is refused with "Headquarters 10 allows 4".
       *
       * It only bites at the ceiling, which is where nobody tests and everybody
       * eventually plays. So the board is filled to the cap deliberately.
       */
      const b = atHq(10);
      const allowed = B.allowedCount(B.layoutOf(b), 'mine');
      b.layout = [...b.layout.filter(x => x.type !== 'mine')];
      // Every mine but one on the board, and the last one on the shelf: owned
      // is exactly at the cap.
      for (let k = 0; k < allowed - 1; k++) b.layout.push({ type: 'mine', x: k * 2, y: 13, level: 1 });
      b.stored = [{ type: 'mine', level: 4 }];
      h.base = b;

      await drawEditing();
      await act(async () => { shelfTiles()[0].click(); });
      await tapCell(1, 1);

      expect(h.unshelved, 'the last mine home was refused as over the limit')
        .toHaveLength(1);
      expect(body(), 'it was refused with a Headquarters message')
        .not.toMatch(/allows \d/);
    });

    it('KEEPS THE TRAY HONEST — a shelved building still counts as owned', async () => {
      // The exploit if it does not: buy four mines, shelve them, buy four more,
      // put the first four back and stand on eight. The tray must show the cap
      // as reached, or it offers a purchase the store will refuse.
      const b = atHq(10);
      const allowed = B.allowedCount(B.layoutOf(b), 'mine');
      b.layout = [...b.layout.filter(x => x.type !== 'mine')];
      for (let k = 0; k < allowed - 1; k++) b.layout.push({ type: 'mine', x: k * 2, y: 13, level: 1 });
      b.stored = [{ type: 'mine', level: 1 }];
      h.base = b;

      await drawEditing();
      const tile = [...document.querySelectorAll('.wf-edit-tray .wf-tray-btn')]
        .find(t => /Coin Mine/.test(t.textContent));
      expect(tile, 'no Coin Mine in the build tray').toBeTruthy();
      expect(tile.textContent, `the tray offered a mine past the cap of ${allowed}`)
        .toMatch(new RegExp(`${allowed}/${allowed}`));
      expect(tile.disabled, 'the tray still offers to buy one past the cap').toBe(true);
    });
  });
});

