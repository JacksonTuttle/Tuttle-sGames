/**
 * warfareTutorial.test.jsx — the Warfare walkthrough, and its auto-open.
 *
 * Warfare is the hardest game here to arrive at cold: the treasury fills while
 * you are away, the defences fight without you, and the first raid most people
 * see is one that already happened to them. The founding screen explains none
 * of that.
 *
 * Two things are tested, and they fail differently:
 *
 *   THE SCRIPT — every scene is reachable and says something. A scene nobody
 *   can get to is exactly the bug a data-driven tutorial exists to prevent.
 *
 *   THE SANDBOX — it writes NOTHING. A tutorial that founds a base, spends
 *   coins, or posts a raid is not a tutorial, and this one runs the real raid
 *   sim against a real generated base, so the question is a fair one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ base: null, guest: false, writes: [] }));

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({
  db: {}, auth: { currentUser: { uid: 'me', displayName: 'Me', email: 'me@x.com' } },
}));
vi.mock('../../../utils/social/guest', () => ({ isGuest: () => h.guest, can: () => true }));
vi.mock('../../../utils/social/admin', async (io) => ({ ...(await io()), isAdmin: () => false }));
vi.mock('../../../utils/social/friends', () => ({ setActiveGame: vi.fn(), clearActiveGame: vi.fn() }));
vi.mock('../../../utils/economy/coins', async (io) => ({
  ...(await io()),
  listenUserCoins: (uid, cb) => { cb({ coins: 50000 }); return () => {}; },
}));
// Every write this game can make, watched. None of them may fire.
vi.mock('../../../utils/warfare/baseStore', async (io) => {
  const real = await io();
  const spy = (name) => (...args) => { h.writes.push({ name, args }); return Promise.resolve(); };
  return {
    ...real,
    listenBase: (uid, cb) => { cb(h.base); return () => {}; },
    listenRaidsOnMe: () => () => {},
    createBase: spy('createBase'),
    saveLayout: spy('saveLayout'),
    buildOrUpgrade: spy('buildOrUpgrade'),
    collectVault: spy('collectVault'),
    settleRaid: spy('settleRaid'),
  };
});

const { default: Warfare } = await import('../../../pages/games/warfare/TurtleWarfareGame');
const { default: Tutorial } = await import('../../../pages/games/warfare/WarfareTutorial');
const { SCENES, SCENE_IDS, ready } = await import('../../../utils/warfare/warfareTour');

const draw = async (el) => {
  const out = render(el);
  await act(async () => {});
  return out;
};
const onTour = (c) => !!c.querySelector('.tt-tut-skip');
const buttonWith = (c, re) => [...c.querySelectorAll('button')].find(b => re.test(b.textContent));

beforeEach(() => {
  h.base = null;
  h.guest = false;
  h.writes = [];
  localStorage.clear();
});

describe('the script', () => {
  it('HAS A TITLE AND A BODY ON EVERY SCENE', () => {
    for (const s of SCENES) {
      expect(s.title, `${s.id} has no title`).toBeTruthy();
      expect(s.body?.length, `${s.id} barely says anything`).toBeGreaterThan(40);
    }
  });

  it('TEACHES THE FOUR THINGS A NEW PLAYER IS ACTUALLY MISSING', () => {
    // Not the building list — the things that are frightening or invisible.
    const all = SCENES.map(s => `${s.title} ${s.body}`).join(' ').toLowerCase();
    expect(all, 'never says what a raid can take').toMatch(/treasury/);
    expect(all, 'never says the rest of your coins are safe').toMatch(/cannot be touched|untouchable|nowhere else/);
    expect(all, 'never mentions the shield').toMatch(/shield|nobody can touch/);
    expect(all, 'never explains the Headquarters ceiling').toMatch(/headquarters/);
  });

  it('GATES THE TWO SCENES THAT ASK FOR SOMETHING', () => {
    // A tutorial you can tap Next through is a tutorial nobody read.
    const army = SCENES.find(s => s.id === 'army');
    const raid = SCENES.find(s => s.id === 'raid');
    expect(ready(army, { army: {} }), 'the army scene moved on with no army').toBe(false);
    expect(ready(army, { army: { grunt: 4 } })).toBe(true);
    expect(ready(raid, { raided: false }), 'the raid scene moved on without a raid').toBe(false);
    expect(ready(raid, { raided: true })).toBe(true);
  });

  it('reaches every scene by pressing what is on screen', async () => {
    const { container } = await draw(<Tutorial onClose={() => {}} />);
    const seen = [];
    for (let step = 0; step < SCENES.length * 3; step += 1) {
      const title = container.querySelector('.tt-tut-title')?.textContent;
      if (title && !seen.includes(title)) seen.push(title);
      // The army scene needs a troop picked before its button exists.
      const troop = buttonWith(container, /Footsoldier/);
      const go = container.querySelector('.tt-tut-go');
      if (go) await act(async () => { fireEvent.click(go); });
      else if (troop) await act(async () => { fireEvent.click(troop); });
      else break;
    }
    // Everything up to the raid, which takes over the screen and is its own
    // test below.
    expect(seen.length, `only saw: ${seen.join(' | ')}`).toBeGreaterThanOrEqual(6);
  });

  it('REACHES THE REAL RAID SCREEN, which is the whole point of it', async () => {
    // The raid is not described, it is played — the same RaidScreen the live
    // game uses, running the same sim against a base from the same generator.
    // Walking the scenes has to actually arrive there.
    const { container } = await draw(<Tutorial onClose={() => {}} />);
    for (let step = 0; step < 12; step += 1) {
      if (container.querySelector('.wf-timer')) break;
      const troop = buttonWith(container, /Footsoldier/);
      const go = container.querySelector('.tt-tut-go');
      if (go) await act(async () => { fireEvent.click(go); });
      else if (troop) await act(async () => { fireEvent.click(troop); });
      else break;
    }
    // BY THE RAID CLOCK, not by "there is a grid on screen" — the tutorial's
    // own scenes draw a BaseGrid too, so that detector matched scene one and
    // the walk stopped before it had gone anywhere. The timer belongs to
    // RaidScreen and to nothing else.
    expect(container.querySelector('.wf-timer'), 'never got to the raid').toBeTruthy();
    expect(container.querySelector('.wf-army'), 'no troops to deploy').toBeTruthy();
    expect(container.querySelector('.tt-tut-skip'),
      'the tutorial card is still wrapped around it').toBeFalsy();
  });

  it('lists its scenes in one place, so a test can walk them', () => {
    expect(SCENE_IDS).toEqual(SCENES.map(s => s.id));
    expect(new Set(SCENE_IDS).size, 'two scenes share an id').toBe(SCENE_IDS.length);
  });
});

describe('the sandbox', () => {
  it('WRITES NOTHING AT ALL', async () => {
    // It runs the real raid sim against a real generated base. If any of that
    // reached the store, a walkthrough would be founding bases and posting
    // raids for people who have not started playing.
    const { container } = await draw(<Tutorial onClose={() => {}} />);
    for (let step = 0; step < 12; step += 1) {
      const troop = buttonWith(container, /Footsoldier/);
      const go = container.querySelector('.tt-tut-go');
      if (go) await act(async () => { fireEvent.click(go); });
      else if (troop) await act(async () => { fireEvent.click(troop); });
      else break;
    }
    expect(h.writes, `it wrote: ${h.writes.map(w => w.name).join(', ')}`).toHaveLength(0);
  });
});

describe('opening by itself', () => {
  it('OPENS FOR SOMEBODY WITH NO BASE', async () => {
    const { container } = await draw(<Warfare />);
    expect(onTour(container), 'a new player was left on the founding screen').toBe(true);
  });

  it('LANDS ON THE FOUNDING SCREEN once it is done with', async () => {
    const { container } = await draw(<Warfare />);
    await act(async () => { fireEvent.click(container.querySelector('.tt-tut-skip')); });
    expect(onTour(container)).toBe(false);
    expect(container.textContent).toMatch(/Found your base/);
  });

  it('NEVER AMBUSHES THE SAME PLAYER TWICE', async () => {
    const first = await draw(<Warfare />);
    expect(onTour(first.container)).toBe(true);
    first.unmount();
    const second = await draw(<Warfare />);
    expect(onTour(second.container), 'it came back a second time').toBe(false);
  });

  it('DOES NOT FIRE WHILE THE BASE IS STILL LOADING', async () => {
    // `undefined` is "not known yet". Treating it as "no base" throws a
    // five-minute tutorial at somebody who has played for weeks.
    h.base = undefined;
    const { container } = await draw(<Warfare />);
    expect(onTour(container)).toBe(false);
    expect(container.textContent).toMatch(/Reading your base/i);
  });

  it('leaves a player who already has a base alone', async () => {
    h.base = { uid: 'me', name: 'Base', layout: [], vault: 0, troops: {} };
    const { container } = await draw(<Warfare />);
    expect(onTour(container)).toBe(false);
  });

  it('LEAVES GUESTS ALONE, and does not spend their one showing', async () => {
    h.guest = true;
    await draw(<Warfare />);
    expect(localStorage.getItem('wf.tour.me'),
      'a guest burned the one showing without seeing it').toBeNull();
  });

  it('can be played again from the founding screen', async () => {
    localStorage.setItem('wf.tour.me', '1');
    const { container } = await draw(<Warfare />);
    expect(onTour(container)).toBe(false);
    await act(async () => { fireEvent.click(buttonWith(container, /walkthrough/i)); });
    expect(onTour(container), 'there is no way back to it').toBe(true);
  });

  it('keeps the turtle walkthrough separate from this one', async () => {
    // One record per game. Seeing the Tycoon's must not silently skip this.
    localStorage.setItem('tt.tour.me', '1');
    const { container } = await draw(<Warfare />);
    expect(onTour(container), 'the turtle record suppressed Warfare\'s').toBe(true);
  });
});
