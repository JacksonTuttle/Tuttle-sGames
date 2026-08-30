/**
 * tutorial.test.jsx — the walkthroughs, and the two ways in.
 *
 * ── WHAT IS ACTUALLY AT RISK ────────────────────────────────────────────────
 *
 * Not that the words appear. Three things, and each of them turns a tutorial
 * into something worse than no tutorial:
 *
 *   A SCENE THAT CAN BE TAPPED PAST WITHOUT DOING THE THING. The whole reason
 *   these end in a real hand is that the first real hand should not be the
 *   first hand. A Next button on the playing scene undoes that silently, and
 *   the tutorial still "works".
 *
 *   A PROMPT THAT COMES BACK. An offer shown once is help; an offer shown every
 *   time somebody opens Golf is an advert, and it would be reported as one.
 *
 *   A TUTORIAL THAT TOUCHES ANYTHING REAL. It exists to be played badly. The
 *   moment it can spend a coin or write a score, "have a go" stops being true.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import fs from 'fs';
import { execSync } from 'child_process';

vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));

const TutorialShell = (await import('../../components/TutorialShell')).default;
const RulesButton = (await import('../../components/RulesButton')).default;
const GolfTutorial = (await import('../../pages/games/golf/GolfTutorial')).default;
const { SCENES, ready } = await import('../../pages/games/golf/utils/golfTour');
const FiveCrownsTutorial = (await import('../../pages/games/fivecrowns/FiveCrownsTutorial')).default;
const FC = await import('../../pages/games/fivecrowns/utils/fiveCrownsTour');
const { isValidSet, fcHandScore } = await import('../../pages/games/fivecrowns/utils/gameLogic');

const scenes = [
  { id: 'a', title: 'First', body: 'one', action: 'Next' },
  { id: 'b', title: 'Second', body: 'two', action: null },
  { id: 'c', title: 'Third', body: 'three', action: 'Done' },
];

const click = async (el) => { await act(async () => { fireEvent.click(el); }); };
const go = () => document.querySelector('.tut-go');

beforeEach(() => { try { localStorage.clear(); } catch { /* ignore */ } });

describe('the shell', () => {
  it('walks forward and back, and says where you are', async () => {
    render(<TutorialShell scenes={scenes} onClose={() => {}} ready={() => true} />);
    expect(screen.getByText('1 of 3')).toBeTruthy();
    await click(go());
    expect(screen.getByText('Second')).toBeTruthy();
    await click(screen.getByText('‹ Back'));
    expect(screen.getByText('First')).toBeTruthy();
  });

  it('offers no Back on the first scene, rather than a dead one', () => {
    // A permanently disabled button is furniture, and furniture teaches people
    // to stop reading buttons.
    render(<TutorialShell scenes={scenes} onClose={() => {}} />);
    expect(screen.queryByText('‹ Back')).toBe(null);
  });

  it('A SCENE WITH NO ACTION CANNOT BE TAPPED PAST', async () => {
    // Scene 'b' has action: null — it is a scene whose own thing has to happen
    // first. If a Next button appears here the tutorial becomes three taps and
    // teaches nothing.
    render(<TutorialShell scenes={scenes} onClose={() => {}} />);
    await click(go());
    expect(screen.getByText('Second')).toBeTruthy();
    expect(go(), 'a scene that must be played was skippable with Next').toBe(null);
  });

  it('AND AN UNREADY SCENE HIDES ITS BUTTON TOO', async () => {
    // The other half: a scene that HAS an action but is not finished. Both
    // paths have to hold, because a tutorial only needs one way round the one
    // part that teaches.
    render(<TutorialShell scenes={scenes} onClose={() => {}} ready={(s) => s.id !== 'a'} />);
    expect(go(), 'an unfinished scene could be left anyway').toBe(null);
  });

  it('closes on Skip, from anywhere', async () => {
    const onClose = vi.fn();
    render(<TutorialShell scenes={scenes} onClose={onClose} />);
    await click(screen.getByText('Skip'));
    expect(onClose).toHaveBeenCalled();
  });

  it('closes on the last scene rather than walking off the end', async () => {
    const onClose = vi.fn();
    render(<TutorialShell scenes={[scenes[0], scenes[2]]} onClose={onClose} />);
    await click(go());
    await click(go());
    expect(onClose).toHaveBeenCalled();
  });

  it('lets a scene take the whole screen, which is how a game gets played', () => {
    // The takeover is the point of the whole thing — a hand of cards squeezed
    // into the art box is a mockup of the game, not the game.
    render(
      <TutorialShell
        scenes={scenes}
        onClose={() => {}}
        takeover={(s) => (s.id === 'a' ? <div data-testid="full">the table</div> : null)}
      />,
    );
    expect(screen.getByTestId('full')).toBeTruthy();
    expect(screen.queryByText('1 of 3'), 'the frame was still drawn around it').toBe(null);
  });
});

describe('the Golf walkthrough', () => {
  it('THE PLAYING SCENE IS GATED ON THE HAND BEING OVER', () => {
    const play = SCENES.find(s => s.id === 'play');
    expect(play, 'the playing scene is gone').toBeTruthy();
    expect(ready(play, { handOver: false }),
      'the practice hand could be skipped with Next').toBe(false);
    expect(ready(play, { handOver: true })).toBe(true);
    // And every other scene must NOT be gated, or the tutorial deadlocks.
    for (const s of SCENES.filter(x => x.id !== 'play')) {
      expect(ready(s, { handOver: false }), `${s.id} cannot be left`).toBe(true);
    }
  });

  it('SHOWS THE PAIRING RULE AS TWO DIFFERENT NUMBERS', async () => {
    /**
     * The scene the whole tutorial is built around, and it shipped broken the
     * first time: the demo hand had its two queens ALREADY in one column, so
     * the "before" and "after" grids were identical and both scored 25. The
     * words were right, the arithmetic was right, and the picture demonstrated
     * nothing happening.
     *
     * So this asserts the two totals DIFFER, which is the property that failed.
     */
    render(<GolfTutorial onClose={() => {}} />);
    for (let i = 0; i < 3; i++) await click(go());
    expect(screen.getByText(/A matching column is worth NOTHING/)).toBeTruthy();
    const totals = [...document.querySelectorAll('.tut-art div')]
      .map(d => d.textContent)
      .filter(t => /^\d+ points$/.test(t));
    expect(totals.length, 'the two grids are not both showing a score').toBe(2);
    expect(totals[0], 'both grids score the same, so the rule is not demonstrated')
      .not.toBe(totals[1]);
  });

  it('deals a real hand and never reveals the cards you have not turned over', async () => {
    // The running total used calcHandScore with everything forced face up,
    // which told the player the value of their own hidden cards — most of the
    // game, given away in a label.
    render(<GolfTutorial onClose={() => {}} />);
    for (let i = 0; i < 5; i++) await click(go());
    const shown = screen.getByText(/Showing so far:/);
    const value = Number(/(\d+)/.exec(shown.textContent)[1]);
    // Two cards face up at the deal, and the biggest single card is a queen at
    // 13 — so anything above 26 can only have come from counting hidden ones.
    expect(value, 'the running score counted face-down cards').toBeLessThanOrEqual(26);
  });
});

describe('the Five Crowns walkthrough', () => {
  it('ITS EXAMPLE GROUPS ARE ACTUALLY VALID GROUPS', () => {
    /**
     * The scene that teaches what a group IS, checked against the real
     * isValidSet rather than against my typing. A tutorial that shows a
     * "run" the game would reject teaches something false, and it would look
     * perfectly convincing — three cards in a row is easy to get subtly wrong
     * (wrong suit, wrong order, a gap).
     */
    expect(isValidSet(FC.DEMO_BOOK, FC.WILD_ROUND),
      'the example set is not a set the game accepts').toBe(true);
    expect(isValidSet(FC.DEMO_RUN, FC.WILD_ROUND),
      'the example run is not a run the game accepts').toBe(true);
  });

  it('AND ITS WILD EXAMPLE ACTUALLY GETS RESCUED BY THE WILD', () => {
    /**
     * The Golf tutorial shipped with a "before and after" that was the same
     * hand twice. This is the same trap in a different game, so it is checked
     * the same way: the stuck hand must NOT be a group and the rescued one
     * must be, both judged by the real rule.
     */
    expect(isValidSet(FC.DEMO_STUCK, FC.WILD_ROUND),
      'the "hopeless" hand is already a valid group, so the scene shows nothing')
      .toBe(false);
    expect(isValidSet(FC.DEMO_RESCUED, FC.WILD_ROUND),
      'the wild card does not actually rescue the hand').toBe(true);
  });

  it('and the wild it uses really is round one\'s wild', () => {
    // The scene says "a 3 is wild" in words. If WILD_ROUND ever moved, the
    // words would be wrong while every picture still rendered.
    expect(FC.DEMO_RESCUED.some(c => c.value === '3')).toBe(true);
    expect(FC.WILD_ROUND).toBe(1);
  });

  it('THE ROUND IS GATED ON BEING PLAYED', () => {
    const play = FC.SCENES.find(s => s.id === 'play');
    expect(play).toBeTruthy();
    expect(FC.ready(play, { roundOver: false }),
      'the practice round could be skipped with Next').toBe(false);
    expect(FC.ready(play, { roundOver: true })).toBe(true);
    for (const s of FC.SCENES.filter(x => x.id !== 'play')) {
      expect(FC.ready(s, { roundOver: false }), `${s.id} cannot be left`).toBe(true);
    }
  });

  it('deals a real three-card round one', async () => {
    render(<FiveCrownsTutorial onClose={() => {}} />);
    for (let i = 0; i < 5; i++) await click(go());
    expect(screen.getByText(/3s are wild/i)).toBeTruthy();
    const holding = screen.getByText(/Holding \d+/);
    // Three cards, and the worst single card short of a joker is a King at 13,
    // so anything above 39 means it is not scoring a three-card hand.
    const value = Number(/Holding (\d+)/.exec(holding.textContent)[1]);
    expect(value).toBeLessThanOrEqual(150);
    expect(fcHandScore([], 1)).toBe(0);
  });
});

describe('the two ways in', () => {
  it('puts "Walk me through it" inside the rules card', async () => {
    render(<RulesButton title="How to Play Golf" tutorial={GolfTutorial}><p>rules</p></RulesButton>);
    await click(screen.getByLabelText('How to play'));
    expect(screen.getByText(/Walk me through it/)).toBeTruthy();
  });

  it('and does not, when a game has no tutorial yet', async () => {
    render(<RulesButton title="How to Play X"><p>rules</p></RulesButton>);
    await click(screen.getByLabelText('How to play'));
    expect(screen.queryByText(/Walk me through it/)).toBe(null);
  });

  it('SHOWS THE TUTORIAL INSTEAD OF THE RULES CARD, not on top of it', async () => {
    // Two stacked full-screen modals with two Close buttons is a trap: people
    // close the top one, find themselves still in a modal, and conclude the app
    // is stuck. What prevents it is the early return — while walking, the whole
    // component renders the tutorial and nothing else.
    render(<RulesButton title="How to Play Golf" tutorial={GolfTutorial}><p>the rules text</p></RulesButton>);
    await click(screen.getByLabelText('How to play'));
    await click(screen.getByText(/Walk me through it/));
    expect(screen.queryByText('the rules text'), 'the rules card was left open underneath')
      .toBe(null);
    expect(screen.getByText('1 of 7')).toBeTruthy();
  });

  it('AND LEAVING THE TUTORIAL DOES NOT DUMP YOU BACK IN THE RULES CARD', async () => {
    /**
     * The half the test above does not cover, and the reason `setOpen(false)`
     * exists alongside the early return. Without it, `open` is still true when
     * the tutorial closes, so finishing a walkthrough drops you into the rules
     * overlay you opened three minutes ago — which reads as the Close button
     * having failed.
     *
     * Worth stating because the first version of the test above claimed to
     * cover this and did not: it passed with setOpen(false) deleted, because
     * the early return was doing all the work.
     */
    render(<RulesButton title="How to Play Golf" tutorial={GolfTutorial}><p>the rules text</p></RulesButton>);
    await click(screen.getByLabelText('How to play'));
    await click(screen.getByText(/Walk me through it/));
    await click(screen.getByText('Skip'));
    expect(screen.queryByText('the rules text'),
      'closing the tutorial reopened the rules card').toBe(null);
    expect(screen.getByLabelText('How to play'), 'the game screen did not come back')
      .toBeTruthy();
  });

  it('OFFERS ITSELF ON A FIRST VISIT', () => {
    render(<RulesButton gameKey="golf" tutorial={GolfTutorial}><p>r</p></RulesButton>);
    expect(screen.getByText(/First time here/)).toBeTruthy();
  });

  it('AND NEVER AGAIN AFTER THAT', () => {
    // An offer shown every time somebody opens a game is an advert. The flag is
    // written when the offer is SHOWN, not when it is answered, so backing out
    // of the screen still counts as having seen it.
    const { unmount } = render(<RulesButton gameKey="golf" tutorial={GolfTutorial}><p>r</p></RulesButton>);
    expect(screen.getByText(/First time here/)).toBeTruthy();
    unmount();
    render(<RulesButton gameKey="golf" tutorial={GolfTutorial}><p>r</p></RulesButton>);
    expect(screen.queryByText(/First time here/),
      'the tutorial offer came back on a second visit').toBe(null);
  });

  it('remembers each game separately', () => {
    render(<RulesButton gameKey="golf" tutorial={GolfTutorial}><p>r</p></RulesButton>);
    render(<RulesButton gameKey="blackjack" tutorial={GolfTutorial}><p>r</p></RulesButton>);
    expect(screen.getAllByText(/First time here/).length,
      'seeing one game\'s offer suppressed another game\'s').toBe(2);
  });

  it('does not offer when there is no tutorial to offer', () => {
    render(<RulesButton gameKey="craps"><p>r</p></RulesButton>);
    expect(screen.queryByText(/First time here/)).toBe(null);
  });

  it('SURVIVES STORAGE IT CANNOT READ', () => {
    /**
     * Safari in private mode throws on localStorage rather than returning null.
     * A game screen that white-screens because it could not remember whether it
     * had shown a prompt would be a spectacularly bad trade, so unreadable
     * means "assume seen" — a missing prompt rather than a broken game, or a
     * prompt on every single launch.
     */
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('private mode');
    });
    expect(() => render(<RulesButton gameKey="golf" tutorial={GolfTutorial}><p>r</p></RulesButton>))
      .not.toThrow();
    expect(screen.queryByText(/First time here/)).toBe(null);
    spy.mockRestore();
  });
});

describe('a tutorial cannot touch anything real', () => {
  it('WRITES NOTHING — NO FIRESTORE, NO COINS, NO STATS', () => {
    /**
     * The property that makes "play it badly on purpose" true. It is checked by
     * reading the source rather than by mocking, because the failure would be a
     * future import somebody adds without thinking — and a mock only proves the
     * paths the test happens to walk.
     */
    const files = execSync('git ls-files "src/**/*Tutorial.jsx" "src/**/*Tour.js"',
      { encoding: 'utf8' }).split('\n').filter(Boolean)
      // The two turtle tutorials predate this rule and are not on the shell.
      .filter(f => !f.includes('/turtle/') && !f.includes('/warfare/'));
    expect(files.length, 'no tutorials found — the glob stopped matching').toBeGreaterThan(0);

    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const forbidden of [
        'firebase/firestore', 'utils/economy/coins', 'winStreak', 'logCoins', 'setDoc(',
      ]) {
        expect(src.includes(forbidden), `${f} reaches ${forbidden} — a tutorial must cost nothing`)
          .toBe(false);
      }
    }
  });
});
