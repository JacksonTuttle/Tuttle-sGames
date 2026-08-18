/**
 * screens.test.jsx — Turtle Warfare's screens, and the things about them that
 * are not obvious from looking.
 *
 * The model and the battle are tested elsewhere and hard. What is left here is
 * the wiring, and wiring fails in ways that render perfectly:
 *
 *   · a build tray whose prices come from somewhere other than the catalogue;
 *   · a grid that draws your base but never sends a tap anywhere;
 *   · an army picker that lets you bring more than your Keep can carry, so the
 *     raid is refused at the last moment with a number you were never shown;
 *   · a rules page quoting figures nobody has checked against the game — the
 *     failure this app has already shipped once, for months.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';

const h = vi.hoisted(() => ({ base: null, coins: 50000, built: [], created: 0, saved: [] }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@example.com' } },
}));
vi.mock('../../../utils/guest', async (io) => ({ ...(await io()), isGuest: () => false }));
vi.mock('../../../utils/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/coinLog', () => ({ logCoins: vi.fn() }));
vi.mock('../../../utils/coins', async (io) => ({
  ...(await io()),
  listenUserCoins: (uid, cb) => { cb({ coins: h.coins }); return () => {}; },
}));
vi.mock('../../../utils/baseStore', () => ({
  listenBase: (uid, cb) => { cb(h.base); return () => {}; },
  listenRaidsOnMe: (uid, cb) => { cb([]); return () => {}; },
  createBase: async () => { h.created += 1; return {}; },
  saveLayout: async (uid, layout) => { h.saved.push(layout); },
  buildOrUpgrade: async (uid, base, coins, type, at) => { h.built.push({ type, at }); },
  __esModule: true,
  collectVault: async () => 1234,
  findTarget: async () => null,
  settleRaid: async () => 0,
}));

const { default: TurtleWarfareGame } = await import('../../../pages/games/warfare/TurtleWarfareGame');
const { WarfareRules } = await import('../../../pages/games/warfare/WarfareHowToPlay');
const B = await import('../../../utils/base');
const R = await import('../../../utils/raid');

const started = () => ({
  ...B.newBase(), uid: 'me', name: 'Fort', vault: 900, vaultAt: Date.now(),
});

const draw = async (node) => {
  const out = render(node);
  await act(async () => {});
  return out;
};
const body = () => document.body.textContent;
const tapText = async (re) => {
  const btn = [...document.querySelectorAll('button')].find(b => re.test(b.textContent));
  expect(btn, `no button matching ${re}`).toBeTruthy();
  await act(async () => { btn.click(); });
};

beforeEach(() => {
  h.base = started();
  h.coins = 50000;
  h.built = [];
  h.created = 0;
  h.saved = [];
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

describe('the base tab', () => {
  it('DRAWS EVERY BUILDING THE BASE ACTUALLY HAS', async () => {
    await draw(<TurtleWarfareGame />);
    const drawn = document.querySelectorAll('.wf-b').length;
    expect(drawn, 'the grid drew nothing').toBe(B.layoutOf(h.base).length);
  });

  it('PRICES THE TRAY FROM THE CATALOGUE, not from a second list', async () => {
    // A tray with its own numbers is a shop quoting prices the till does not
    // charge — and the till is buildOrUpgrade, which reads base.js.
    await draw(<TurtleWarfareGame />);
    const tray = [...document.querySelectorAll('.wf-tray-btn')];
    expect(tray.length).toBe(B.BUILD_MENU.length);
    for (const type of B.BUILD_MENU) {
      const btn = tray.find(b => b.textContent.includes(B.BUILDINGS[type].name));
      expect(btn, `${type} is missing from the tray`).toBeTruthy();
      const have = B.layoutOf(h.base).filter(b => b.type === type).length;
      const expected = have >= B.BUILDINGS[type].max
        ? 'max' : B.placeCost(type).toLocaleString();
      expect(btn.textContent, `${type} is priced wrong`).toContain(expected);
    }
  });

  it('PLACES A BUILDING WHERE YOU TAP, and tells the store which one', async () => {
    // The whole editor in one path: pick from the tray, tap the grid, and a
    // real build reaches the store with the coordinates you chose.
    await draw(<TurtleWarfareGame />);
    await tapText(/Wall/);
    const grid = document.querySelector('.wf-grid');
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
    await act(async () => {
      grid.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
    });
    expect(h.built, 'the tap never reached the store').toHaveLength(1);
    expect(h.built[0].type).toBe('wall');
    expect(h.built[0].at).toEqual({ x: 0, y: 0 });
  });

  it('REFUSES A SPOT THAT IS TAKEN, and says so', async () => {
    await draw(<TurtleWarfareGame />);
    await tapText(/Wall/);
    const grid = document.querySelector('.wf-grid');
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
    // (5,5) is the Keep in the starting layout.
    await act(async () => {
      grid.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 55, clientY: 55 }));
    });
    expect(h.built, 'it built on top of the Keep').toHaveLength(0);
    expect(body()).toMatch(/already there/i);
  });

  it('WILL NOT SPEND COINS YOU DO NOT HAVE', async () => {
    h.coins = 0;
    await draw(<TurtleWarfareGame />);
    await tapText(/Wall/);
    const grid = document.querySelector('.wf-grid');
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
    await act(async () => {
      grid.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
    });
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
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
    await act(async () => {
      grid.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: cx, clientY: cy }));
    });
  };
  /** Select the building at layout index `i` by tapping its own tile. */
  const selectBuilding = async (i) => {
    const tiles = [...document.querySelectorAll('.wf-b')];
    await act(async () => { tiles[i].click(); });
  };

  it('OFFERS A MOVE ON ANY BUILDING, the Keep included', async () => {
    // Where the thing everybody is aiming at sits is the single biggest
    // decision in a layout, so it would be an odd one to freeze.
    await draw(<TurtleWarfareGame />);
    const keep = B.layoutOf(h.base).findIndex(b => b.type === 'outpost');
    await selectBuilding(keep);
    expect(body(), 'the Keep cannot be moved').toMatch(/Move/);
  });

  it('MOVES IT WHERE YOU TAP, and charges nothing for it', async () => {
    await draw(<TurtleWarfareGame />);
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapGrid(5, 5);   // cell 0,0 on a 120px grid

    expect(h.saved, 'the move never reached the store').toHaveLength(1);
    expect(h.saved[0][i]).toMatchObject({ type: 'cannon', x: 0, y: 0 });
    expect(h.built, 'moving charged for a new building').toHaveLength(0);
  });

  it('LEAVES EVERY OTHER BUILDING WHERE IT WAS', async () => {
    // A move that rewrites the layout is one keystroke from a move that
    // reorders or drops something, and nothing on screen would show it.
    await draw(<TurtleWarfareGame />);
    const before = B.layoutOf(h.base);
    const i = before.findIndex(b => b.type === 'mine');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapGrid(5, 115);

    const after = h.saved[0];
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
    await draw(<TurtleWarfareGame />);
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
    await tapGrid(nudge.x * 10 + 5, nudge.y * 10 + 5);

    expect(h.saved, 'a one-cell nudge was refused as an overlap').toHaveLength(1);
    expect(h.saved[0][i]).toMatchObject({ x: nudge.x, y: nudge.y });
  });

  it('REFUSES A SPOT SOMETHING ELSE IS ON, and says so', async () => {
    await draw(<TurtleWarfareGame />);
    const layout = B.layoutOf(h.base);
    const i = layout.findIndex(b => b.type === 'mine');
    const keep = layout.find(b => b.type === 'outpost');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapGrid(keep.x * 10 + 5, keep.y * 10 + 5);

    expect(h.saved, 'it moved onto the Keep').toHaveLength(0);
    expect(body()).toMatch(/already there/i);
  });

  it('REFUSES A SPOT THAT HANGS OFF THE GRID', async () => {
    await draw(<TurtleWarfareGame />);
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapGrid(115, 115);   // a 2x2 at the last cell does not fit

    expect(h.saved, 'a 2x2 was placed hanging off the edge').toHaveLength(0);
    expect(body()).toMatch(/grid/i);
  });

  it('CAN BE CANCELLED, and then the grid is not a destination picker', async () => {
    await draw(<TurtleWarfareGame />);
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
    await draw(<TurtleWarfareGame />);
    const i = B.layoutOf(h.base).findIndex(b => b.type === 'cannon');
    await selectBuilding(i);
    await tapText(/^Move$/);
    await tapText(/Wall/);
    await tapGrid(5, 5);
    expect(h.saved, 'the move was still armed under a build').toHaveLength(0);
    expect(h.built, 'the build did not happen either').toHaveLength(1);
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
      .toContain(`${R.ARMY_SPACE[B.MAX_LEVEL - 1]}`);
  });

  it('IS HONEST ABOUT THE BATTLE NOT BEING POLICED', async () => {
    // It runs on the attacker's phone with nothing watching. Players should be
    // told that plainly rather than discovering it, and it is the reason the
    // loot is small.
    await draw(<WarfareRules />);
    expect(body()).toMatch(/attacker.{0,3}s phone/i);
  });
});
