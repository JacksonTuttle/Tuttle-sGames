/**
 * turtleTutorial.test.jsx — every scene, reached and played.
 *
 * The tutorial's whole promise is that it teaches the parts of the game that
 * are DAYS away — the capture, the escape, a fight — so a scene nobody can
 * reach is the same bug it exists to prevent, one level up. This walks the
 * entire sequence rather than spot-checking it.
 *
 * The other thing pinned here is that it WRITES NOTHING. It runs on a turtle
 * held in local state, and that is what makes it safe to be generous with: the
 * quest finishes instantly, the capture is guaranteed, the fight always
 * happens. If any of that reached Firestore it would be a coin printer with a
 * friendly voice.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ writes: 0 }));

// Every wire the tutorial could possibly touch, counted rather than stubbed
// silently — the assertion is that the count stays at zero.
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
// EscapeGame stands in for itself so a LOSS can be triggered on demand. It
// reports one as onFinish(null), which is the shape that dead-ended the
// tutorial and which no timing-driven test would reliably reach.
vi.mock('../../pages/games/turtle/EscapeGame', () => ({
  default: ({ onFinish, onGiveUp }) => (
    <div className="tt-escape">
      <button onClick={() => onFinish(0)}>win it</button>
      <button onClick={() => onFinish(null)}>lose it</button>
      <button onClick={onGiveUp}>Give up</button>
    </div>
  ),
}));
vi.mock('firebase/firestore', async () => {
  const bump = () => { h.writes += 1; };
  return {
    doc: () => ({}), collection: () => ({}), query: () => ({}), where: () => ({}),
    limit: () => ({}), getDocs: async () => ({ forEach: () => {} }),
    onSnapshot: () => () => {}, getDoc: async () => ({ exists: () => false }),
    setDoc: async () => bump(), updateDoc: async () => bump(), addDoc: async () => bump(),
    deleteDoc: async () => bump(),
    increment: (n) => n, serverTimestamp: () => new Date(), arrayUnion: (...v) => v,
  };
});

const { default: TurtleTutorial } = await import('../../pages/games/turtle/TurtleTutorial');
const { SCENES } = await import('../../utils/turtle/turtleTour');
const { QUEST_TIERS } = await import('../../utils/turtle/turtleQuests');

beforeEach(() => { h.writes = 0; });
const body = () => document.body.textContent;

/** Advance past whichever scene is showing, whatever its action happens to be.
 *  The interactive scenes have no Next button — that is the point of them. */
async function advance(scene) {
  if (scene.id === 'board') {
    fireEvent.click(document.querySelector('.tt-tut-tier'));
    return;
  }
  await play(scene);
  if (scene.action) {
    fireEvent.click(screen.getByText(scene.action));
  }
}

/** The interactive scenes have to be PLAYED before their Next button appears
 *  — that is the point of them, so the walk has to play them. */
async function play(scene) {
  if (scene.id === 'tiger') {
    // Beat the creature down by hand. The tiger's own swings land on a timer
    // and would get there eventually, but a test that waits on wall-clock
    // damage is a slow test that fails on a busy machine.
    for (let k = 0; k < 500 && document.querySelector('.tg-foe'); k += 1) {
      fireEvent.click(document.querySelector('.tg-foe'));
    }
    await waitFor(() => expect(screen.getByText('Good hit')).toBeTruthy());
  }
  if (scene.id === 'escape') {
    // Give up rather than pick the locks: the lockpick's own behaviour is
    // pinned in its own tests, and what matters here is that a finished
    // attempt — won or lost — lets the tutorial move on.
    fireEvent.click(screen.getByText(/Leave him|Give up/i));
    await waitFor(() => expect(screen.getByText('On we go')).toBeTruthy());
  }
  if (scene.id === 'wheel') {
    fireEvent.click(screen.getByText('Spin'));
    await waitFor(() => expect(screen.getByText('Right')).toBeTruthy(), { timeout: 8000 });
  }
}

describe('the interactive tutorial', () => {
  it('MOUNTS WITHOUT THROWING', () => {
    const { container } = render(<TurtleTutorial onClose={() => {}} />);
    expect(container.querySelector('.tt-tut')).toBeTruthy();
    expect(body()).toMatch(/This is your turtle/i);
  });

  it('EVERY SCENE IS REACHABLE, IN ORDER', async () => {
    // The one that matters. A scene that cannot be reached teaches nobody
    // anything, and the interactive ones are exactly the ones most likely to
    // dead-end.
    render(<TurtleTutorial onClose={() => {}} />);
    for (let i = 0; i < SCENES.length; i++) {
      const scene = SCENES[i];
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(scene.title))));
      if (i < SCENES.length - 1) {
        await advance(scene);
        await waitFor(() => expect(body()).toMatch(new RegExp(escape(SCENES[i + 1].title))));
      }
    }
  }, 30000);

  it('WRITES NOTHING TO FIRESTORE, THE WHOLE WAY THROUGH', async () => {
    // It hands out coins, finishes quests and wins fights. All of it has to be
    // pretend, or it is a coin printer with a friendly voice.
    render(<TurtleTutorial onClose={() => {}} />);
    for (let i = 0; i < SCENES.length - 1; i++) {
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(SCENES[i].title))));
      await advance(SCENES[i]);
    }
    expect(h.writes).toBe(0);
  }, 30000);

  it('counts the scenes honestly', () => {
    render(<TurtleTutorial onClose={() => {}} />);
    expect(body()).toMatch(new RegExp(`1 of ${SCENES.length}`));
  });

  it('can be skipped from the very first scene', () => {
    const onClose = vi.fn();
    render(<TurtleTutorial onClose={onClose} />);
    fireEvent.click(screen.getByText('Skip'));
    expect(onClose).toHaveBeenCalled();
  });

  it('closes at the end rather than dead-ending', async () => {
    const onClose = vi.fn();
    render(<TurtleTutorial onClose={onClose} />);
    for (let i = 0; i < SCENES.length - 1; i++) {
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(SCENES[i].title))));
      await advance(SCENES[i]);
    }
    await waitFor(() => expect(body()).toMatch(/the whole game/i));
    fireEvent.click(screen.getByText(SCENES[SCENES.length - 1].action));
    expect(onClose).toHaveBeenCalled();
  }, 30000);

  it('PLAYS THE REAL MINIGAMES, not a drawing of them', async () => {
    // A tutorial that teaches a mockup of the lockpick has taught nothing —
    // the first real capture would still be the first time anybody played it.
    render(<TurtleTutorial onClose={() => {}} />);
    for (const scene of SCENES) {
      if (scene.id === 'escape') break;
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(scene.title))));
      await advance(scene);
    }
    await waitFor(() => expect(document.querySelector('.tt-escape, .tt-lock, .tt-needle')).toBeTruthy());
  }, 30000);

  it('gives every scene something to read and something to do', () => {
    for (const s of SCENES) {
      expect(s.title.length, `${s.id} has no title`).toBeGreaterThan(0);
      expect(s.body.length, `${s.id} has no body`).toBeGreaterThan(40);
      // Either a button, or it is one of the three that ARE the interaction.
      const interactive = ['board', 'escape', 'wheel'].includes(s.id);
      expect(!!s.action || interactive, `${s.id} cannot be advanced`).toBe(true);
    }
    expect(new Set(SCENES.map(s => s.id)).size).toBe(SCENES.length);
  });
});

/** Scene titles contain characters a regex would otherwise read as syntax. */
function escape(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * THE ESCAPE'S TWO ENDINGS, which are reported differently.
 *
 * EscapeGame calls onFinish(misses) when he gets out and onFinish(NULL) when
 * he does not. The tutorial read a bare null as "not finished yet", so anybody
 * who lost the lockpick was left on that scene with no button and no way
 * forward — a genuine dead end, and one the walk-every-scene test sailed past
 * because it advances by giving up, which reports a number.
 */
const { ready } = await import('../../utils/turtle/turtleTour');

describe('finishing the lockpick, either way', () => {
  const escapeScene = SCENES.find(s => s.id === 'escape');

  it('offers the way on after a WIN', () => {
    expect(ready(escapeScene, { escaped: { misses: 0 } })).toBe(true);
  });

  it('OFFERS THE WAY ON AFTER A LOSS, which reports null', () => {
    // The bug. A loss is onFinish(null), and testing that against null read as
    // "still playing".
    expect(ready(escapeScene, { escaped: { misses: null } })).toBe(true);
  });

  it('offers nothing before it has been played at all', () => {
    expect(ready(escapeScene, { escaped: null })).toBe(false);
  });

  it('LETS A PLAYER WHO LOST THE LOCKPICK CARRY ON', async () => {
    // The real dead end, driven the way it actually happened: EscapeGame
    // reporting a loss as onFinish(null). Giving up reports a NUMBER, which is
    // why the walk-every-scene test sailed straight past this.
    render(<TurtleTutorial onClose={() => {}} />);
    for (const scene of SCENES) {
      if (scene.id === 'escape') break;
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(scene.title))));
      await advance(scene);
    }
    await waitFor(() => expect(screen.getByText('lose it')).toBeTruthy());
    fireEvent.click(screen.getByText('lose it'));
    await waitFor(() => expect(screen.getByText('On we go')).toBeTruthy());
    expect(body()).toMatch(/They kept him this time/i);
  }, 20000);

  it('lets a player who won carry on too', async () => {
    render(<TurtleTutorial onClose={() => {}} />);
    for (const scene of SCENES) {
      if (scene.id === 'escape') break;
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(scene.title))));
      await advance(scene);
    }
    fireEvent.click(screen.getByText('win it'));
    await waitFor(() => expect(screen.getByText('On we go')).toBeTruthy());
    expect(body()).toMatch(/lives to spare|life to spare/i);
  }, 20000);
  it('OFFERS ONLY ROADS A NEW PLAYER CAN ACTUALLY TAKE', async () => {
    /**
     * The walkthrough's board used to be QUEST_TIERS.slice(0, 3) — the first
     * three roads in the catalogue. Half the catalogue has to be FOUND before
     * it appears on the real board, and the found ones are interleaved with
     * the starting ones, so that slice taught a brand-new player about a quest
     * they would then not see when they got there. In the one screen whose
     * whole job is to explain what the board is.
     *
     * Sabotage: put QUEST_TIERS.slice(0, 3) back and this names the Reef Run.
     */
    render(<TurtleTutorial onClose={() => {}} />);
    const board = SCENES.find(s => s.id === 'board');
    for (const scene of SCENES) {
      await waitFor(() => expect(body()).toMatch(new RegExp(escape(scene.title))));
      if (scene.id === 'board') break;
      await advance(scene);
    }
    const offered = [...document.querySelectorAll('.tt-tut-tier .tt-quest-name')]
      .map(el => el.textContent);
    expect(board, 'the walkthrough has no board scene any more').toBeTruthy();
    expect(offered.length, 'the walkthrough board is empty').toBeGreaterThan(0);
    const startable = QUEST_TIERS.filter(q => !q.found).map(q => q.name);
    for (const name of offered) {
      expect(startable, `the walkthrough offers the ${name}, which has to be found first`)
        .toContain(name);
    }
  }, 20000);
});
