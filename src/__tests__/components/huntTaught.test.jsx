/**
 * huntTaught.test.jsx — the hunt is actually explained.
 *
 * The tiger was folded into the tycoon after the tutorial was written, and
 * nothing connected the two. The result was a whole half of the game with no
 * tutorial scene at all, taught instead by a single panel on the screen you
 * see BEFORE you name him — read once, by somebody who has not played yet, and
 * then gone for good. Everything a player would actually wonder about later
 * was unreachable by then.
 *
 * The specific thing that reads as the game being broken, and that nothing
 * said anywhere: CREATURES SCALE WITH YOUR CLAWS. You rank up Power, the very
 * next creature has more health, and the obvious conclusion is that the
 * upgrade did nothing — or worse, that you were robbed. It is deliberate, the
 * kill time is meant to be flat and the PAY is what rises, and that has to be
 * said out loud somewhere a player will find it.
 *
 * So this pins coverage rather than wording: which topics are taught, and that
 * they are reachable after the tiger is already yours. Wording can change
 * freely — a topic silently disappearing is the regression.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('../../utils/guest', () => ({ isGuest: () => false }));
vi.mock('../../utils/coinLog', () => ({ logCoins: () => Promise.resolve(true) }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
  limit: () => ({}), getDocs: async () => ({ forEach: () => {} }),
  onSnapshot: () => () => {}, getDoc: async () => ({ exists: () => false }),
  setDoc: async () => {}, updateDoc: async () => {}, addDoc: async () => {},
  deleteDoc: async () => {}, increment: (n) => n, serverTimestamp: () => new Date(),
  arrayUnion: (...v) => v,
}));

const { default: HuntTab } = await import('../../pages/games/turtle/HuntTab');
const { SCENES } = await import('../../utils/turtleTour');

/** A turtle who already owns a ranked-up tiger — the player who has questions. */
const HUNTER = {
  name: 'Shelly', color: 'moss', pattern: 'plates',
  fortune: 4, speed: 3, shell: 4, satchel: 3,
  huntName: 'Rajah', huntPower: 5, huntSpeed: 4, huntFury: 3, huntKills: 120,
};

const words = () => document.body.textContent.toLowerCase();

/**
 * The topics that have to be covered somewhere. Each is a list of acceptable
 * phrasings, so rewriting the copy does not break the test but dropping the
 * subject does.
 */
const TOPICS = {
  'that the tiger exists at all': [/tiger|rajah/],
  'that you tap to help': [/tap/],
  'that he fights without you': [/on his own|by himself|alone|with or without you|while you sleep|away from the app/],
  'that creatures scale with you': [/scale|grow|keep up|keeps? growing/],
  'that there is a daily ceiling': [/a day|daily|ceiling|today/],
  'that he banks time while you are away': [/away|asleep|sleep|twelve|12 hours/],
};

describe('the tour teaches the hunt', () => {
  const script = SCENES.map((s) => `${s.title} ${s.body}`).join(' ').toLowerCase();

  it('HAS SCENES FOR IT AT ALL — it had none when the hunt was merged in', () => {
    const hunt = SCENES.filter((s) => /hunt|claws/.test(s.art || ''));
    expect(hunt.length, 'the tutorial skips half the game').toBeGreaterThanOrEqual(2);
  });

  for (const [topic, patterns] of Object.entries(TOPICS)) {
    it(`covers ${topic}`, () => {
      expect(patterns.some((re) => re.test(script)), `the tour never mentions ${topic}`).toBe(true);
    });
  }

  it('makes the hunt scene something you PLAY, like the other real ones', () => {
    // A scene you can tap Next through is a scene nobody read. The tiger
    // swinging by himself is the whole lesson, and it only lands if you are
    // watching his hits arrive between your own.
    const tiger = SCENES.find((s) => s.id === 'tiger');
    expect(tiger, 'no tiger scene').toBeTruthy();
    expect(tiger.art).toBe('hunt');
  });
});

describe('the hunt screen explains itself, permanently', () => {
  const open = () => {
    render(<HuntTab uid="me" turtle={HUNTER} coins={999999} userDoc={{}} say={() => {}} />);
    fireEvent.click(screen.getByText('Guide'));
  };

  it('HAS A GUIDE REACHABLE AFTER HE IS NAMED, not only before', () => {
    // The original panel lived on the wake screen, so the only people who
    // could read it were people who had never played.
    open();
    expect(document.querySelectorAll('.tt-teach').length).toBeGreaterThan(0);
  });

  it('SAYS OUT LOUD THAT PREY SCALES, and that pay is what rises', () => {
    // The single most confusing thing in the game, and it was nowhere.
    open();
    expect(words()).toMatch(/scale|grow|keep up/);
    expect(words()).toMatch(/pays|pay/);
  });

  it('explains what each claw does, in the tiger’s own numbers', () => {
    open();
    for (const claw of ['power', 'speed', 'fury']) {
      expect(words(), `${claw} unexplained`).toContain(claw);
    }
  });

  it('explains both limits — the day and the time away', () => {
    open();
    expect(words()).toMatch(/a day|daily/);
    expect(words()).toMatch(/hours/);
  });

  it('tells a new hunter the guide is there', () => {
    // Discoverability. A tab nobody taps is the wake-screen panel again.
    render(<HuntTab uid="me" turtle={{ ...HUNTER, huntKills: 0 }} coins={0}
      userDoc={{}} say={() => {}} />);
    expect(screen.getByText(/read the guide/i)).toBeTruthy();
  });

  it('stops nagging once you clearly know how to hunt', () => {
    render(<HuntTab uid="me" turtle={{ ...HUNTER, huntKills: 400 }} coins={0}
      userDoc={{}} say={() => {}} />);
    expect(screen.queryByText(/read the guide/i)).toBeNull();
  });
});
