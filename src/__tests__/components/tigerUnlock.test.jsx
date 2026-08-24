/**
 * tigerUnlock.test.jsx — the tiger waits for a finished voyage.
 *
 * The bug this pins: the gate read `lifetime > 0`, and `lifetime` moves when
 * the SATCHEL is collected as well as when a quest comes home. So the tiger
 * appeared the first time a player tapped Collect — before they had ever sent
 * the turtle anywhere — while the panel on screen said "bring your first quest
 * home and it will show itself".
 *
 * It was not a wording slip. The gate exists for a stated reason, in HuntTab's
 * own header: a new player already has a satchel, a quest board, upgrades,
 * milestones, chests, prestige and a wheel to learn, and dropping a second full
 * system on the hatchery buries all of it. Collecting the satchel is step one
 * of that loop, not the end of it, so the gate was firing a whole quest-cycle
 * early — which is exactly the burying it was written to prevent.
 *
 * The distinction is impossible to see from `lifetime` alone, so homecomings
 * are counted. Both halves are pinned here: a satchel-only turtle must NOT see
 * him, and a turtle who has been round the loop must.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/economy/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
  limit: () => ({}), getDocs: async () => ({ forEach: () => {} }),
  onSnapshot: () => () => {}, getDoc: async () => ({ exists: () => false }),
  setDoc: async () => {}, updateDoc: async () => {}, addDoc: async () => {},
  deleteDoc: async () => {}, increment: (n) => n, serverTimestamp: () => new Date(),
  arrayUnion: (...v) => v,
}));

const { default: HuntTab } = await import('../../pages/games/turtle/HuntTab');
const turtle = await import('../../utils/turtle/turtle');

const show = (turtle) => {
  render(<HuntTab uid="me" turtle={turtle} coins={0} userDoc={{}} say={() => {}} />);
  return document.body.textContent;
};

/** A turtle who has collected coins but never finished a quest. */
const SATCHEL_ONLY = {
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 1, speed: 1, shell: 1, satchel: 1, lifetime: 4200,
};

describe('when the tiger shows himself', () => {
  it('STAYS HIDDEN FROM A TURTLE WHO HAS ONLY EVER EMPTIED HIS SATCHEL', () => {
    // The bug, stated as plainly as it happened. 4,200 coins collected at home
    // and not one road travelled.
    expect(show(SATCHEL_ONLY)).toMatch(/watching the camp/i);
    expect(show(SATCHEL_ONLY)).not.toMatch(/come out of the trees/i);
  });

  it('APPEARS ONCE A VOYAGE HAS COME HOME', () => {
    expect(show({ ...SATCHEL_ONLY, voyages: 1 })).toMatch(/come out of the trees/i);
  });

  it('is not fooled by a big balance, however it was earned', () => {
    // A patient player could sit at home for weeks. Coins are not the loop.
    expect(show({ ...SATCHEL_ONLY, lifetime: 5000000 })).toMatch(/watching the camp/i);
  });

  it('treats a turtle who has never earned anything the same way', () => {
    expect(show({ ...SATCHEL_ONLY, lifetime: 0 })).toMatch(/watching the camp/i);
  });

  it('NEVER TAKES BACK A TIGER SOMEBODY ALREADY TAMED', () => {
    // The upgrade hazard. Players who woke him under the old, looser gate must
    // keep him, whatever their voyage count says — losing a named companion to
    // a rules tweak would be unforgivable.
    const tamed = {
      ...SATCHEL_ONLY,
      huntName: 'Rajah', huntPower: 3, huntSpeed: 2, huntFury: 1, huntKills: 40,
    };
    expect(show(tamed)).not.toMatch(/watching the camp/i);
    expect(show(tamed)).toMatch(/Rajah/);
  });

  it('promises exactly what it delivers', () => {
    // The copy and the gate agreed on nothing before. If the wording drifts
    // back to talking about coins, this is the thing that notices.
    expect(show(SATCHEL_ONLY)).toMatch(/quest/i);
  });
});

describe('counting homecomings', () => {
  const src = String(turtle.claimQuest) + String(turtle.resolveEscape);

  it('COUNTS BOTH WAYS A QUEST CAN END', () => {
    // A rescue is still a homecoming. Counting only the clean claim would mean
    // a player whose first quest ended in capture — and who then fought their
    // way out — had somehow not been on a voyage.
    expect(String(turtle.claimQuest), 'a clean claim is not counted')
      .toMatch(/voyages/);
    expect(String(turtle.resolveEscape), 'a rescue is not counted')
      .toMatch(/voyages/);
    expect(src.match(/voyages/g)).toHaveLength(2);
  });

  it('never counts a plain satchel collection', () => {
    expect(String(turtle.collectSatchel)).not.toMatch(/voyages/);
  });
});
