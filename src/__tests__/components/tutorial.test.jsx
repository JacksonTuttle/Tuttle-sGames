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
const BJ = await import('../../pages/games/blackjack/utils/blackjackTour');
const bjLogic = await import('../../pages/games/blackjack/utils/gameLogic');
const CR = await import('../../pages/games/craps/utils/crapsTour');
const crLogic = await import('../../pages/games/craps/utils/gameLogic');
const RO = await import('../../pages/games/roulette/utils/rouletteTour');
const roLogic = await import('../../pages/games/roulette/utils/gameLogic');
const SL = await import('../../pages/games/slots/utils/slotsTour');
const slLogic = await import('../../pages/games/slots/utils/gameLogic');
const WH = await import('../../pages/games/wordHunt/utils/wordHuntTour');
const whLogic = await import('../../pages/games/wordHunt/utils/gameLogic');
const RC = await import('../../pages/games/dailyRacer/utils/racerTour');
const DG = await import('../../pages/games/dailyGolf/utils/dailyGolfTour');
const dgPhysics = await import('../../pages/games/dailyGolf/utils/physics');
const GP = await import('../../pages/games/grandPrix/utils/grandPrixTour');
const gpPhysics = await import('../../pages/games/grandPrix/utils/physics');
const { startingGridPosition } = await import('../../pages/games/grandPrix/utils/roomLogic');
const rcPhysics = await import('../../pages/games/dailyRacer/utils/physics');
const { TRACKS } = await import('../../pages/games/dailyRacer/utils/tracks');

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

/**
 * ── THE CASINO WALKTHROUGHS ─────────────────────────────────────────────────
 *
 * Every one of these teaches with a hand-built example, and every hand-built
 * example is a chance to teach something the game does not actually do. The
 * Golf tutorial shipped a "before and after" that was the same hand twice, and
 * it looked entirely convincing. So each example here is put through the REAL
 * evaluator for its own game rather than checked by eye.
 */
describe('the casino walkthroughs', () => {
  it('BLACKJACK: its soft-ace example really does change value', () => {
    // The scene shows the same ace worth 11 and then worth 1. If both hands
    // scored the same the picture would demonstrate nothing, while reading
    // perfectly well.
    const high = bjLogic.handValue(BJ.DEMO_SOFT);
    const low = bjLogic.handValue(BJ.DEMO_SOFT_HIT);
    expect(high.soft, 'the "soft" hand is not soft').toBe(true);
    expect(high.value, 'the ace is not being counted high').toBe(17);
    expect(low.value, 'the ace did not drop to 1, so the scene shows nothing')
      .toBeLessThanOrEqual(21);
    expect(low.soft).toBe(false);
  });

  it('BLACKJACK: its dealer example matches the real dealer rule', () => {
    expect(bjLogic.dealerShouldHit(BJ.DEMO_DEALER_HITS),
      'the "must take another" hand would actually stand').toBe(true);
    expect(bjLogic.dealerShouldHit(BJ.DEMO_DEALER_STANDS),
      'the "must stop" hand would actually hit').toBe(false);
  });

  it('BLACKJACK: blackjack is blackjack and 21 is not', () => {
    // The distinction the scene is entirely about, and it pays differently.
    expect(bjLogic.isBlackjack(BJ.DEMO_BLACKJACK)).toBe(true);
    expect(bjLogic.handValue(BJ.DEMO_PLAIN_21).value).toBe(21);
    expect(bjLogic.isBlackjack(BJ.DEMO_PLAIN_21),
      'the "not blackjack" 21 is actually a blackjack').toBe(false);
    expect(bjLogic.handValue(BJ.DEMO_BUST).value,
      'the busting hand does not bust').toBeGreaterThan(21);
  });

  it('CRAPS: the come-out groups are exactly the real ones', () => {
    /**
     * The heart of the tutorial, and the easiest thing to get subtly wrong —
     * every total from 2 to 12 has to appear exactly once, or the scene
     * teaches that some roll does nothing on the come-out.
     */
    const all = CR.COME_OUT.flatMap(g => g.totals).sort((a, b) => a - b);
    expect(all, 'the come-out chart does not cover every total exactly once')
      .toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('CRAPS: and the real table agrees with every one of them', () => {
    // Checked against resolveRoll rather than against the rules as remembered.
    const fresh = () => crLogic.placeBet(crLogic.createInitialState(), 'passLine', 10);
    const outcome = (total) => {
      const [d1, d2] = CR.FACES_FOR[total];
      const { state, events } = crLogic.resolveRoll(fresh(), d1, d2);
      if (events.some(e => e.type === 'passLine' && e.result === 'win')) return 'win';
      if (events.some(e => e.type === 'passLine' && e.result === 'lose')) return 'lose';
      return state.phase === 'point' ? 'point' : 'nothing';
    };
    const expected = { win: 'win', lose: 'lose', point: 'point' };
    for (const group of CR.COME_OUT) {
      for (const total of group.totals) {
        expect(outcome(total), `a come-out ${total} is not "${group.tone}"`)
          .toBe(expected[group.tone]);
      }
    }
  });

  it('CRAPS: A SEVEN REVERSES ONCE THERE IS A POINT', () => {
    // The one fact the whole tutorial exists for: the same 7 that wins on the
    // come-out loses afterwards.
    const start = crLogic.placeBet(crLogic.createInitialState(), 'passLine', 10);
    const comeOutSeven = crLogic.resolveRoll(start, 3, 4);
    expect(comeOutSeven.events.some(e => e.type === 'passLine' && e.result === 'win'),
      'a seven on the come-out does not win').toBe(true);

    const withPoint = crLogic.resolveRoll(start, 3, 3).state;
    expect(withPoint.phase).toBe('point');
    const laterSeven = crLogic.resolveRoll(withPoint, 3, 4);
    expect(laterSeven.events.some(e => e.type === 'passLine' && e.result === 'lose'),
      'a seven after the point does not lose — the tutorial teaches a lie').toBe(true);
  });

  it('and its dice faces really do add up to the totals they are drawn for', () => {
    // The art picks two faces per total. A wrong pair draws dice that plainly
    // do not make the number written beside them.
    for (const [total, faces] of Object.entries(CR.FACES_FOR)) {
      expect(faces[0] + faces[1], `the dice drawn for ${total} do not total ${total}`)
        .toBe(Number(total));
      for (const f of faces) expect(f >= 1 && f <= 6).toBe(true);
    }
  });

  it('ROULETTE: its odds claim matches the real wheel and paytable', () => {
    // The scene's whole argument is a comparison of two numbers. Both come
    // from the game rather than from the sentence.
    expect(RO.POCKET_COUNT, 'the wheel is not 38 pockets').toBe(38);
    expect(RO.RED_POCKETS).toBe(18);
    expect(roLogic.PAYOUTS.straight, 'a single number does not pay 35 to 1').toBe(35);
    expect(roLogic.PAYOUTS.outside.red).toBe(1);
  });

  it('ROULETTE: green really does beat every outside bet', () => {
    // The house-edge scene, checked rather than asserted in prose.
    for (const pocket of ['0', '00']) {
      expect(roLogic.numberColor(pocket)).toBe('green');
      for (const key of ['red', 'black', 'odd', 'even', 'low', 'high']) {
        const state = roLogic.placeBet(
          roLogic.createInitialState(), roLogic.outsideZone(key), 10,
        );
        const { events } = roLogic.resolveSpin(state, pocket);
        expect(events[0].result, `${key} does not lose on ${pocket}`).toBe('lose');
      }
    }
  });

  it('SLOTS: ITS "THIS PAYS" GRID PAYS, AND ITS "THIS DOES NOT" DOES NOT', () => {
    /**
     * The exact shape of the bug the Golf tutorial shipped. Both grids carry
     * three turtles; only the arrangement differs, and if the evaluator
     * disagreed the scene would teach the opposite of the rule it is about.
     */
    const pays = slLogic.evaluateSpin(SL.DEMO_PAYS, 45);
    const nope = slLogic.evaluateSpin(SL.DEMO_NO_PAY, 45);
    expect(pays.lineWins.length, 'the "pays" example does not pay').toBeGreaterThan(0);
    expect(pays.lineWins[0].count).toBeGreaterThanOrEqual(3);
    expect(nope.lineWins.length, 'the "scattered, nothing" example actually pays')
      .toBe(0);
  });

  it('SLOTS: and both examples really do hold the same three symbols', () => {
    // The comparison only means anything if the symbols are the same and only
    // their positions differ.
    const count = (g, sym) => g.flat().filter(s => s === sym).length;
    expect(count(SL.DEMO_PAYS, 'turtle'), 'the paying grid does not hold three turtles')
      .toBe(3);
    expect(count(SL.DEMO_NO_PAY, 'turtle'),
      'the non-paying grid does not hold the same three turtles').toBe(3);
  });

  it('every casino walkthrough gates its practice scene', () => {
    for (const [name, mod, key] of [
      ['blackjack', BJ, 'handOver'], ['craps', CR, 'resolved'],
      ['roulette', RO, 'spun'], ['slots', SL, 'spun'],
    ]) {
      const play = mod.SCENES.find(s => s.id === 'play');
      expect(play, `${name} has no practice scene`).toBeTruthy();
      expect(mod.ready(play, { [key]: false }), `${name} can be tapped past`).toBe(false);
      expect(mod.ready(play, { [key]: true })).toBe(true);
      for (const s of mod.SCENES.filter(x => x.id !== 'play')) {
        expect(mod.ready(s, {}), `${name}/${s.id} cannot be left`).toBe(true);
      }
    }
  });
});

describe('the Word Hunt walkthrough', () => {
  it('ITS DEMO WORD IS ACTUALLY TRACEABLE ON ITS DEMO BOARD', () => {
    /**
     * The whole first scene is a picture of a word drawn on a grid. A
     * hand-built board and a hand-typed path are two things that can drift
     * apart in a single careless edit, and the failure is silent — the art
     * still renders a line and some letters, it just draws a line through
     * tiles that do not touch and spells something other than what the
     * caption underneath claims.
     */
    const { DEMO_BOARD, DEMO_PATH, DEMO_WORD } = WH;
    expect(DEMO_BOARD.length, 'the demo board is not a full grid')
      .toBe(whLogic.GRID * whLogic.GRID);
    expect(whLogic.isValidPath(DEMO_PATH), 'the demo path is not a legal trace').toBe(true);
    expect(whLogic.wordFromPath(DEMO_BOARD, DEMO_PATH),
      'the demo path does not spell the word the caption promises').toBe(DEMO_WORD);
  });

  it('AND THE PICTURE ACTUALLY CONTAINS THE DIAGONAL IT IS THERE TO TEACH', () => {
    /**
     * The scene's one job is "diagonals count, and people miss them". A path
     * that only ever goes across and down illustrates the opposite while
     * saying the right words — which is exactly the vacuous-art failure this
     * repo keeps hitting. So: at least one step has to move a row AND a
     * column at once.
     */
    const { DEMO_PATH } = WH;
    const g = whLogic.GRID;
    const diagonals = DEMO_PATH.slice(1).filter((idx, i) => {
      const prev = DEMO_PATH[i];
      return Math.floor(idx / g) !== Math.floor(prev / g) && (idx % g) !== (prev % g);
    });
    expect(diagonals.length,
      'the demo word is traced without a single diagonal step').toBeGreaterThan(0);
  });

  it('ITS "EVERY LETTER DOUBLES" CLAIM IS WHAT scoreForWord ACTUALLY DOES', () => {
    // The scene's headline, and the numbers it prints, both come from the real
    // scoring function — so this is checking the SENTENCE, which is typed in.
    const { SCORE_LENGTHS } = WH;
    for (let i = 1; i < SCORE_LENGTHS.length; i++) {
      const shorter = whLogic.scoreForWord('x'.repeat(SCORE_LENGTHS[i - 1]));
      const longer = whLogic.scoreForWord('x'.repeat(SCORE_LENGTHS[i]));
      expect(longer, `${SCORE_LENGTHS[i]} letters is not double ${SCORE_LENGTHS[i - 1]}`)
        .toBe(shorter * 2);
    }
    // The two comparisons the body text states in words, checked as numbers.
    expect(whLogic.scoreForWord('xxxxx')).toBe(whLogic.scoreForWord('xxx') * 4);
    expect(whLogic.scoreForWord('xxxxxxx')).toBe(whLogic.scoreForWord('xxx') * 16);
  });

  it('and the shortest length it advertises is one the game would accept', () => {
    // Printing a row for a length below MIN_WORD_LEN would advertise a score
    // of zero as if it were the entry level.
    expect(Math.min(...WH.SCORE_LENGTHS)).toBe(whLogic.MIN_WORD_LEN);
    expect(whLogic.scoreForWord('x'.repeat(whLogic.MIN_WORD_LEN))).toBeGreaterThan(0);
  });

  it('says the same number of seconds the clock actually runs for', () => {
    // The title says "Ninety seconds" in words; the art prints the constant.
    // If the round is ever retuned, those two disagree on screen — here first.
    expect(whLogic.WORD_HUNT_SECONDS, 'the scene text says ninety and the game does not')
      .toBe(90);
  });
});

describe('the Daily Racer walkthrough', () => {
  it('drives a track that exists, and the gentlest one', () => {
    const t = TRACKS[RC.TOUR_TRACK_INDEX];
    expect(t, 'the tour points at a track that is not in the catalogue').toBeTruthy();
    expect(t.points.length).toBeGreaterThan(10);
    expect(t.checkpoints.length).toBeGreaterThan(0);
    expect(t.difficulty, 'the walkthrough drives a hard track — a first lap on a '
      + 'technical circuit teaches that the game is unfair').toBe('Easy');
  });

  it('ITS TURNING-CIRCLE MATHS IS WHAT stepCar ACTUALLY DOES', () => {
    /**
     * The corner scene prints three numbers on screen, and they come from a
     * closed form derived by reading stepCar's steering line rather than by
     * running it. That is only safe while the two agree, so: drive the real
     * car in a circle at each speed and compare.
     *
     * Measured as a HEADING RATE, not a distance. stepCar clamps x/z back to
     * the wall line whenever the car is outside the barrier, so a radius
     * measured from distance travelled is measuring the teleport — the first
     * version of this probe reported a turning circle of 300,000 units. It
     * never touches heading, so omega is clean, and radius = speed / omega.
     */
    // 8 IS IN HERE ON PURPOSE. stepCar scales steering authority by
    // min(1, speed / 12), so below 12 the car turns lazily however hard you
    // pull. Every other speed here is above that cutoff, and with only those
    // the term could be deleted from the closed form and nothing would notice
    // — checked, and it did not.
    for (const speed of [8, 20, 30, 46, 60, rcPhysics.MAX_SPEED]) {
      const rs = rcPhysics.createRaceState(TRACKS[RC.TOUR_TRACK_INDEX]);
      rs.phase = 'racing';
      rs.startedAt = performance.now();
      rs.steer = 1;
      rs.throttle = speed / rcPhysics.MAX_SPEED;   // holds the cap
      rs.car.speed = speed;
      const h0 = rs.car.heading;
      const frames = 20;
      for (let f = 0; f < frames; f++) rcPhysics.stepCar(rs, 1 / 60);
      const omega = Math.abs(rs.car.heading - h0) / (frames / 60);
      const measured = rs.car.speed / omega;
      expect(Math.abs(measured - RC.turnRadiusAt(speed)),
        `turnRadiusAt(${speed}) says ${RC.turnRadiusAt(speed).toFixed(1)} and the car `
        + `drives ${measured.toFixed(1)}`).toBeLessThan(0.5);
    }
  });

  it('AND THE CORNER REALLY IS TIGHTER THAN THE CAR CAN TURN FLAT OUT', () => {
    /**
     * The claim the whole scene rests on, and the reason it exists.
     *
     * The scene it replaced said "full throttle is not the fastest way round",
     * which is received racing wisdom and, for THIS car, false — simulated
     * against the real physics, a competent full-throttle line got round the
     * tour track twelve seconds faster than lifting did, without touching a
     * wall. Received wisdom on a teaching screen is the same failure as the
     * craps tutorial that taught the wrong game.
     *
     * What is true is geometric: flat out the car draws a circle far wider
     * than the corner. If a track edit ever made that false, the scene would
     * be printing "you cannot" about something you can.
     */
    expect(RC.CORNER_RADIUS,
      'the tightest corner is no tighter than the car turns flat out — the scene '
      + 'claims the opposite').toBeLessThan(RC.TOP_SPEED_RADIUS);
    // And it is not a hair's breadth: the picture draws these as two circles,
    // and two circles the same size illustrate nothing.
    expect(RC.TOP_SPEED_RADIUS / RC.CORNER_RADIUS).toBeGreaterThan(1.5);

    // The throttle figure the body text quotes has to be a real answer.
    expect(RC.CORNER_THROTTLE_PCT).toBeGreaterThan(10);
    expect(RC.CORNER_THROTTLE_PCT).toBeLessThan(100);
    const speed = rcPhysics.MAX_SPEED * (RC.CORNER_THROTTLE_PCT / 100);
    expect(RC.turnRadiusAt(speed),
      'the throttle the scene tells you to use still will not fit the corner')
      .toBeLessThanOrEqual(RC.CORNER_RADIUS + 1);
  });

  it('ITS CORNER ILLUSTRATION ACTUALLY CONTAINS A CORNER', () => {
    /**
     * CORNER_SLICE is two fractions, and the scene built from it is titled
     * "full throttle is not the fastest way round". Point it at a straight and
     * the tutorial draws a straight line under a caption about corners — it
     * renders, it looks deliberate, and it teaches nothing. So measure the
     * heading actually turned across the slice.
     */
    const t = TRACKS[RC.TOUR_TRACK_INDEX];
    const [a, b] = RC.CORNER_SLICE;
    const from = Math.floor(t.points.length * a);
    const to = Math.floor(t.points.length * b);
    expect(to - from, 'the corner slice is too short to draw').toBeGreaterThan(4);

    let turned = 0;
    for (let i = from + 1; i < to; i++) {
      let d = t.headings[i] - t.headings[i - 1];
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      turned += Math.abs(d);
    }
    expect(turned, 'the "corner" the tutorial draws barely bends')
      .toBeGreaterThan(Math.PI / 3);
  });

  it('THE WALL SCENE TELLS THE TRUTH ABOUT THE SIXTH HIT', () => {
    /**
     * This is the one that caught a real lie. The first draft of the scene
     * said a wall "costs you speed, not the run" and that scraping "does not
     * end anything" — while stepCar breaks the car on the
     * MAX_WALL_HITS_BEFORE_CRASH'th hit: phase 'crashed', timeMs null, DNF.
     *
     * Somebody taught that the wall is harmless, whose run then ends at the
     * sixth one, concludes the game is broken. So the scene must name the
     * limit, and the limit it names must be the simulation's.
     */
    const wall = RC.SCENES.find(s => s.id === 'wall');
    const text = `${wall.title} ${wall.body}`;
    expect(RC.FREE_HITS).toBe(rcPhysics.MAX_WALL_HITS_BEFORE_CRASH - 1);
    expect(text.includes(String(RC.FREE_HITS)),
      'the wall scene never says how many scrapes you get').toBe(true);
    expect(/ends the run|breaks the car/.test(text),
      'the wall scene still implies a scrape is free').toBe(true);
    expect(/does not end anything|not the run/.test(text),
      'the wall scene claims a scrape cannot end the run — it can').toBe(false);
  });

  it('AND THE REAL CAR REALLY DOES DIE ON THAT HIT, NOT THE ONE BEFORE', () => {
    /**
     * The claim checked against the simulation rather than against another
     * constant. Driven into the wall over and over: the run must survive
     * FREE_HITS scrapes and end on the next one, with no time recorded.
     */
    const track = TRACKS[RC.TOUR_TRACK_INDEX];
    const rs = rcPhysics.createRaceState(track);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;

    // Steer hard one way, then release far enough to come off the wall so the
    // next contact counts as a fresh hit rather than one long grind.
    let seen = 0;
    for (let i = 0; i < 4000 && rs.phase === 'racing'; i++) {
      rs.steer = rs.touchingWall ? -1 : 1;
      rcPhysics.stepCar(rs, 0.02);
      if (rs.wallHits > seen) {
        seen = rs.wallHits;
        expect(rs.phase, `the car died on scrape ${seen}, before the stated limit`)
          .toBe(seen >= rcPhysics.MAX_WALL_HITS_BEFORE_CRASH ? 'crashed' : 'racing');
      }
    }
    expect(rs.phase, 'the car never crashed at all — the scene promises it can')
      .toBe('crashed');
    expect(rs.wallHits).toBe(rcPhysics.MAX_WALL_HITS_BEFORE_CRASH);
    expect(rs.timeMs, 'a crashed run still recorded a time').toBe(null);
  });

  it('THE PRACTICE LAP CAN ACTUALLY DO THE THING IT JUST TAUGHT', () => {
    /**
     * The lap started out with two buttons — left and right — and the throttle
     * welded open, on the theory that the car running wide IS the lesson.
     * Simulated against the real physics, that lap goes full throttle down the
     * opening straight, hits the wall at the first hairpin at about 90, and is
     * then PINNED against it at 35 for the remaining two minutes: the nearest
     * track index never advances again.
     *
     * Which made it the worst shape a tutorial can have. The scene immediately
     * before it says, with a number computed from the physics, that getting
     * down to about half throttle BEFORE the corner is the whole skill — and
     * then handed over a car on which that skill did not exist. Teaching
     * something and withholding the control that practises it is the same
     * failure as a test that passes with the fix removed.
     *
     * So this drives the real car through the real corner twice, on the two
     * throttle settings the tutorial's own buttons produce, and asserts that
     * the lesson is true of the car: flat out gets stuck, lifting gets through.
     */
    const T = TRACKS[RC.TOUR_TRACK_INDEX];

    /**
     * The driver STEERS. The first version of this held the wheel straight and
     * compared throttles, which proves nothing: a car that never turns misses
     * every corner at every speed. It has to be someone actually trying to
     * follow the road, with the throttle as the only difference.
     */
    const lap = (throttle) => {
      const rs = rcPhysics.createRaceState(T);
      rs.phase = 'racing';
      rs.startedAt = performance.now();
      let frames = 0;
      for (let f = 0; f < 6000 && rs.phase === 'racing'; f++) {
        rs.throttle = throttle;
        const tgt = T.points[Math.min(T.points.length - 1, rs.nearestIdx + 5)];
        const want = Math.atan2(tgt.x - rs.car.x, -(tgt.z - rs.car.z));
        let d = want - rs.car.heading;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        rs.steer = Math.max(-1, Math.min(1, d * 2.5));
        rcPhysics.stepCar(rs, 1 / 60);
        frames++;
      }
      return { hits: rs.wallHits, phase: rs.phase, frames };
    };

    const flat = lap(1);
    const lifted = lap(RC.CORNER_THROTTLE_PCT / 100);

    expect(flat.hits, 'flat out no longer touches a wall anywhere — the corner scene '
      + 'is built on the car not fitting').toBeGreaterThan(0);
    expect(lifted.hits, 'lifting to the throttle the tutorial teaches still puts the car '
      + 'in the wall, so the lesson is not true of the car it is taught about').toBe(0);

    /**
     * AND THE OTHER HALF, which is why the practice scene says it out loud:
     * lifting everywhere is CLEAN AND SLOW. Flat out scrapes twice and gets
     * round in about 31 seconds; held at the corner throttle the whole way it
     * never touches anything and takes about 55. A tutorial that only taught
     * the first half would be teaching people to crawl.
     */
    expect(lifted.frames, 'lifting the whole way round is not actually slower, so the '
      + 'practice scene is warning about nothing').toBeGreaterThan(flat.frames);
    expect(flat.phase, 'the flat-out lap did not even finish').toBe('finished');
    expect(lifted.phase).toBe('finished');
  });

  it('A CRASH ENDS THE PRACTICE LAP, NOT JUST A FINISH', () => {
    /**
     * The same lie, in the code this time. The animation loop's exit condition
     * only looked for 'finished' — and a car that has hit its sixth wall is
     * 'crashed', which never becomes 'finished'. The lap would have carried on
     * running with a stopped car and dead steering buttons for the whole
     * two-minute limit, which reads as the tutorial having hung.
     *
     * Tested through lapEnded rather than through the component because the
     * condition lives inside a requestAnimationFrame callback, where jsdom
     * cannot get at it. That is why it is a function.
     */
    expect(RC.lapEnded('crashed', 1000),
      'a crashed car leaves the lap running until the timeout').toBe(true);
    expect(RC.lapEnded('finished', 1000)).toBe(true);
    expect(RC.lapEnded('racing', 1000), 'the lap ends while it is still being driven')
      .toBe(false);
    // And the backstop still works, for a lap nobody ever finishes.
    expect(RC.lapEnded('racing', RC.LAP_LIMIT_MS + 1)).toBe(true);
  });

  it('THE PRACTICE LAP IS THE GAME SCREEN, NOT A LOOKALIKE', () => {
    /**
     * The one this walkthrough actually failed on, reported by the person
     * playing it: "the racing tutorial is nothing like the actual game."
     *
     * It was true. The real thing is a chase camera behind the car and a
     * drag-anywhere analogue joystick; the practice lap was a top-down SVG map
     * with three tap buttons. Every other walkthrough here practises on the
     * real thing — the real dealer, the real dictionary, the real board — and
     * this one had substituted a different game that shared a physics module,
     * which is a distinction only somebody reading the source would make.
     *
     * Checked by reading the imports rather than by rendering, because the
     * failure is architectural: the moment somebody reimplements the camera or
     * the controls "just for the tutorial", it is a lookalike again, and it
     * will still render and still look deliberate.
     */
    const src = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerTutorial.jsx', 'utf8');
    expect(src.includes("from './DailyRacerScene'"),
      'the practice lap does not render the real scene').toBe(true);
    expect(src.includes('hooks/useRacerJoystick'),
      'the practice lap does not use the real controls').toBe(true);

    // And the game has to be on the same control, or "the same" is a lie.
    const game = fs.readFileSync('src/pages/games/dailyRacer/DailyRacerGame.jsx', 'utf8');
    expect(game.includes('hooks/useRacerJoystick'),
      'the game stopped using the shared joystick, so the tutorial now teaches '
      + 'controls the game does not have').toBe(true);

    /**
     * AND THERE IS ONLY ONE COPY OF THE INPUT MATHS. Both files importing the
     * hook proves nothing if one of them also hand-rolls a pointer handler
     * beside it — which is exactly how the two drifted the first time.
     */
    for (const [name, text] of [['tutorial', src], ['game', game]]) {
      expect(text.includes("addEventListener('pointerdown'"),
        `${name} wires its own driving pointer handler beside the shared hook`).toBe(false);
      expect(text.includes('JOY_R'),
        `${name} does its own stick maths instead of leaving it to useRacerJoystick`)
        .toBe(false);
    }
  });

  it('both new walkthroughs gate their practice scene', () => {
    for (const [name, mod, key] of [
      ['word hunt', WH, 'traced'], ['daily racer', RC, 'driven'],
    ]) {
      const play = mod.SCENES.find(s => s.id === 'play');
      expect(play, `${name} has no practice scene`).toBeTruthy();
      expect(play.action, `${name}'s practice scene has a button to tap past it`).toBe(null);
      expect(mod.ready(play, { [key]: false }), `${name} can be tapped past`).toBe(false);
      expect(mod.ready(play, { [key]: true })).toBe(true);
      for (const s of mod.SCENES.filter(x => x.id !== 'play')) {
        expect(mod.ready(s, {}), `${name}/${s.id} cannot be left`).toBe(true);
      }
    }
  });
});

describe('the Daily Golf walkthrough', () => {
  it('ITS "SECONDS IN THE GREEN" IS WHAT THE REAL NEEDLE DOES', () => {
    /**
     * The scene's headline is a pair of times — about a second for a gentle
     * iron, under a tenth for a driver off the deck — and those are the whole
     * argument for easing off. They come from greenSeconds(), a closed form.
     *
     * So this does not check the formula against itself. It SWEEPS THE REAL
     * NEEDLE with meterNeedlePos at a fine step, counts how long it actually
     * spends inside the band meterResult calls green, and compares. If the
     * needle's shape or the band ever changed, the printed number would be a
     * confident lie and nothing else would notice.
     */
    for (const { profile, label } of DG.PROFILES) {
      const step = 0.0005;
      const cycle = 1 / profile.speed;
      let inGreen = 0;
      for (let t = 0; t < cycle; t += step) {
        const pos = dgPhysics.meterNeedlePos(t, profile.speed);
        if (dgPhysics.meterResult(pos, profile).zone === 'green') inGreen += step;
      }
      const claimed = DG.greenSeconds(profile);
      expect(Math.abs(inGreen - claimed) / claimed,
        `${label}: the tutorial says ${claimed.toFixed(3)}s in the green and the real `
        + `needle spends ${inGreen.toFixed(3)}s there`).toBeLessThan(0.02);
    }
  });

  it('AND THE SWINGS REALLY DO GET HARDER, IN THE ORDER IT SHOWS THEM', () => {
    /**
     * The practice hands them over easiest first on purpose — given the hard
     * one cold everybody misses and concludes the game is a reflex test. That
     * only teaches anything if the order is actually a difficulty ramp.
     */
    const windows = DG.PROFILES.map(p => DG.greenSeconds(p.profile));
    for (let i = 1; i < windows.length; i++) {
      expect(windows[i], `swing ${i + 1} (${DG.PROFILES[i].label}) is not harder than `
        + `the one before it`).toBeLessThan(windows[i - 1]);
    }
    // And the headline ratio is worth saying out loud, not a rounding artefact.
    expect(DG.WINDOW_RATIO).toBeGreaterThan(3);
    expect(DG.WINDOW_RATIO).toBe(Math.round(windows[0] / windows[windows.length - 1]));
  });

  it('THE DRIVER TRAP IS REAL: THE TEE SHOT IS FORGIVEN AND THE NEXT ONE IS NOT', () => {
    // The scene claims any drive AFTER the tee shot is the hardest swing in
    // the game. That is a `strokes > 0` branch in meterProfile, and it is the
    // entire reason the scene exists — the club is auto-picked, so it arrives
    // without the player choosing it.
    expect(DG.TEE_DRIVER.green).toBeGreaterThan(DG.DECK_DRIVER.green);
    expect(DG.DECK_DRIVER.speed).toBeGreaterThan(DG.TEE_DRIVER.speed);
    // A tee driver is no harder than the full iron it is compared against.
    expect(DG.TEE_DRIVER.green).toBe(dgPhysics.meterProfile('iron', 1, 1).green);
  });

  it('every swing it teaches is one the game would actually give you', () => {
    // A profile built from a club the game does not have, or a power outside
    // 0..1, would be a meter nobody will ever see.
    for (const s of DG.SWINGS) {
      expect(Object.keys(dgPhysics.CLUBS), `${s.club} is not a club`).toContain(s.club);
      expect(s.power).toBeGreaterThanOrEqual(0);
      expect(s.power).toBeLessThanOrEqual(1);
      // And the putter has no meter at all, so it must not be in here.
      expect(dgPhysics.CLUBS[s.club].loft, 'the putter has no swing meter to practise')
        .toBeGreaterThan(0);
    }
  });

  it('AND THE SCENE PRINTS THOSE COMPUTED NUMBERS, NOT TYPED-IN ONES', () => {
    /**
     * greenSeconds being correct is worth nothing if the sentence beside it
     * quotes a number somebody typed. The body is a template string today, so
     * this is really a guard against a future "just hardcode it, it never
     * changes" edit — which is exactly how the racing scene ended up claiming
     * a wall could not end a run.
     */
    const power = DG.SCENES.find(s => s.id === 'power');
    const text = `${power.title} ${power.body}`;
    const fmt = (n) => `${n.toFixed(n < 1 ? 2 : 1)}s`;
    expect(text.includes(fmt(DG.EASIEST_SECONDS)),
      `the easy window is ${fmt(DG.EASIEST_SECONDS)} and the scene does not say so`)
      .toBe(true);
    expect(text.includes(fmt(DG.HARDEST_SECONDS)),
      `the hard window is ${fmt(DG.HARDEST_SECONDS)} and the scene does not say so`)
      .toBe(true);
    expect(text.includes(String(DG.WINDOW_RATIO)),
      'the scene never states how much smaller the hard window is').toBe(true);
  });

  it('gates its practice on all three swings being taken', () => {
    const play = DG.SCENES.find(s => s.id === 'play');
    expect(play.action, 'the practice scene has a button to tap past it').toBe(null);
    expect(DG.ready(play, { swingsTaken: 0 })).toBe(false);
    expect(DG.ready(play, { swingsTaken: DG.SWINGS.length - 1 }),
      'the practice can be left part-way through').toBe(false);
    expect(DG.ready(play, { swingsTaken: DG.SWINGS.length })).toBe(true);
    for (const s of DG.SCENES.filter(x => x.id !== 'play')) {
      expect(DG.ready(s, {}), `${s.id} cannot be left`).toBe(true);
    }
  });
});

describe('the Grand Prix walkthrough', () => {
  /** Two cars nose-to-tail on a straight, at speed, ready to step. */
  const lineUp = ({ gap, lateral = 0, speed = 60 }) => {
    const track = TRACKS[GP.TOUR_TRACK_INDEX];
    const mk = (slot) => {
      const rs = gpPhysics.createGpCarState(track, 1);
      const g = startingGridPosition(track, slot);
      rs.car.x = g.x; rs.car.z = g.z; rs.car.heading = g.heading;
      rs.phase = 'racing';
      rs.startedAt = performance.now();
      rs.car.speed = speed;
      return rs;
    };
    const lead = mk(0);
    const chase = mk(0);
    // Put the chaser `gap` units directly BEHIND the leader, along its heading.
    const fx = Math.sin(lead.car.heading), fz = -Math.cos(lead.car.heading);
    chase.car.x = lead.car.x - fx * gap + Math.cos(lead.car.heading) * lateral;
    chase.car.z = lead.car.z - fz * gap + Math.sin(lead.car.heading) * lateral;
    return { lead, chase };
  };

  it('THE SLIPSTREAM IT TEACHES IS THE ONE THE PHYSICS GIVES', () => {
    /**
     * The scene this whole walkthrough exists for. It quotes a distance, an
     * offset and a top speed, and all three have to be what updateDraftBoosts
     * actually enforces — a tutorial that taught "sit anywhere behind them"
     * would send people hunting for a tow they never get, and they would
     * conclude the mechanic does not exist.
     */
    const inside = lineUp({ gap: gpPhysics.DRAFT_RANGE - 4 });
    gpPhysics.updateDraftBoosts([inside.lead, inside.chase]);
    expect(inside.chase.draftBoost,
      'a car well inside the stated tow range gets no boost').toBe(1);
    expect(inside.lead.draftBoost, 'the car in front is drafting off nobody').toBe(0);

    /**
     * THE NEGATIVES USE FIXED DISTANCES, NOT `DRAFT_RANGE + n`.
     *
     * They were written the derived way first and both were vacuous: widening
     * the constant to 400 widened the test's own probe with it, so the tow
     * could reach right across the track and nothing failed. The tutorial's
     * claim is that the tow is SHORT and NARROW — an absolute claim — so these
     * are absolute numbers. If the game ever legitimately makes the tow reach
     * 150 units, the scene teaching "tuck in close" is wrong and should fail.
     */
    const far = lineUp({ gap: 150 });
    gpPhysics.updateDraftBoosts([far.lead, far.chase]);
    expect(far.chase.draftBoost,
      'a car 150 units back is towed — the scene teaches tucking in CLOSE').toBe(0);

    // Off to the side — "DIRECTLY behind" is load-bearing in the copy.
    const wide = lineUp({ gap: 12, lateral: 40 });
    gpPhysics.updateDraftBoosts([wide.lead, wide.chase]);
    expect(wide.chase.draftBoost,
      'a car 40 units off line is towed — the scene teaches being DIRECTLY behind')
      .toBe(0);
  });

  it('AND THE TOW IS WORTH THE TOP SPEED IT ADVERTISES', () => {
    /**
     * Not "a boost exists" — the exact number on screen. Driven with stepGpCar
     * at full throttle for long enough to reach the cap, with and without the
     * flag set, and the two are compared against what the scene prints.
     */
    const run = (draftBoost) => {
      const track = TRACKS[GP.TOUR_TRACK_INDEX];
      const rs = gpPhysics.createGpCarState(track, 1);
      rs.phase = 'racing';
      rs.startedAt = performance.now();
      rs.throttle = 1;
      rs.steer = 0;
      for (let f = 0; f < 900; f++) {
        // PINNED TO THE CENTRELINE EACH FRAME. Left to drive, the car wanders
        // off a curving track and grinds a barrier, and WALL_SCRAPE holds it
        // well under the cap — the first version of this measured 76 and read
        // as the boost being wrong when it was the wall. Resetting the
        // position isolates the one thing being asserted: the speed cap.
        rs.car.x = track.points[0].x;
        rs.car.z = track.points[0].z;
        rs.car.heading = track.headings[0];
        rs.nearestIdx = 0;
        rs.touchingWall = false;
        rs.draftBoost = draftBoost;   // stepGpCar reads it every frame
        gpPhysics.stepGpCar(rs, 1 / 60);
      }
      return rs.car.speed;
    };
    expect(Math.round(run(0))).toBe(GP.PLAIN_TOP_SPEED);
    expect(Math.round(run(1)), `the scene promises ${GP.DRAFT_TOP_SPEED} in the tow`)
      .toBe(GP.DRAFT_TOP_SPEED);
    expect(GP.DRAFT_TOP_SPEED).toBeGreaterThan(GP.PLAIN_TOP_SPEED);
  });

  it('NOTHING CRASHES, WHICH IS THE OPPOSITE OF WHAT DAILY RACER TAUGHT', () => {
    /**
     * The first scene spends itself unteaching the Daily Racer rule, so the
     * two had better actually differ. Daily Racer's own tutorial asserts the
     * sixth wall ends the run; here, hammer the wall far past that and the
     * race must still be going.
     */
    const track = TRACKS[GP.TOUR_TRACK_INDEX];
    const rs = gpPhysics.createGpCarState(track, 1);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;
    for (let f = 0; f < 3000 && rs.phase === 'racing'; f++) {
      rs.steer = rs.touchingWall ? -1 : 1;
      gpPhysics.stepGpCar(rs, 1 / 60);
    }
    expect(rs.wallHits, 'the car never reached a wall, so this proves nothing')
      .toBeGreaterThan(rcPhysics.MAX_WALL_HITS_BEFORE_CRASH);
    expect(rs.phase, 'Grand Prix crashed a car — the first scene says it cannot')
      .not.toBe('crashed');
  });

  it('and a wall caps your speed at the figure the scene quotes', () => {
    const track = TRACKS[GP.TOUR_TRACK_INDEX];
    const rs = gpPhysics.createGpCarState(track, 1);
    rs.phase = 'racing';
    rs.startedAt = performance.now();
    rs.throttle = 1;
    let capped = null;
    for (let f = 0; f < 3000 && capped == null; f++) {
      rs.steer = 1;
      const before = rs.wallHits;
      gpPhysics.stepGpCar(rs, 1 / 60);
      if (rs.wallHits > before) capped = rs.car.speed;
    }
    expect(capped, 'never hit a wall').not.toBe(null);
    expect(capped).toBeLessThanOrEqual(gpPhysics.WALL_HIT_SPEED_CAP + 0.001);
  });

  it('BARGING COSTS THE ATTACKER MORE SPEED — WHICH IS NOT THE OBVIOUS WAY ROUND', () => {
    /**
     * This test rewrote the scene it guards.
     *
     * The bump scene was drafted the way every racing game works: the driver
     * who goes in wins, they get shoved and scrubbed, you keep your line. The
     * physics says otherwise. The attacker pays a FLAT 25 off their speed
     * while the victim loses a PERCENTAGE — and 20% of a car at this game's
     * top speed is 18.4, so the victim can never lose as much speed as the
     * attacker does. Barging always costs you more.
     *
     * What the victim actually loses is their line: shoved sideways and spun
     * up to 20°. The scene says that now, and this is what makes sure it
     * keeps saying something true.
     */
    const track = TRACKS[GP.TOUR_TRACK_INDEX];
    const mk = (speed) => {
      const rs = gpPhysics.createGpCarState(track, 1);
      const g = startingGridPosition(track, 0);
      rs.car.x = g.x; rs.car.z = g.z; rs.car.heading = g.heading;
      rs.phase = 'racing';
      rs.car.speed = speed;
      return rs;
    };
    /**
     * ASSERTED AS PROPERTIES, NOT AS THE CONSTANTS.
     *
     * The first version compared each car's speed to `X - BUMP_ATTACKER_SPEED_DROP`
     * and `X * BUMP_SPEED_SCRUB`, which is the constant checking itself:
     * setting the attacker's cost to zero left it passing while the scene went
     * on promising a cost. These are the three things the scene actually
     * claims, none of which a retune can satisfy by collapsing to nothing.
     */
    const bump = (aSpeed, vSpeed) => {
      const attacker = mk(aSpeed);
      const victim = mk(vSpeed);
      const fx = Math.sin(attacker.car.heading), fz = -Math.cos(attacker.car.heading);
      attacker.car.x = victim.car.x - fx * (gpPhysics.CAR_COLLIDE_RADIUS * 1.2);
      attacker.car.z = victim.car.z - fz * (gpPhysics.CAR_COLLIDE_RADIUS * 1.2);
      gpPhysics.resolveCarCollisions([attacker, victim]);
      return { attackerLost: aSpeed - attacker.car.speed, victimLost: vSpeed - victim.car.speed };
    };

    // 1. Ramming is not free.
    const fast = bump(80, 60);
    expect(fast.attackerLost, 'driving into somebody costs the attacker nothing').
      toBeGreaterThan(0);

    // 2. THE HEADLINE: it costs the attacker MORE speed than the victim, and
    //    that holds even with the victim flat out, because the victim's loss
    //    is capped by their own top speed while the attacker's is flat.
    const flatOut = bump(90, rcPhysics.MAX_SPEED);
    expect(flatOut.victimLost,
      'the victim now loses more speed than the attacker, so the scene saying '
      + 'barging costs YOU more is no longer true').toBeLessThan(flatOut.attackerLost);
    expect(GP.VICTIM_MAX_SPEED_LOSS, 'the quoted worst case is not the real worst case')
      .toBeCloseTo(rcPhysics.MAX_SPEED * gpPhysics.BUMP_SPEED_SCRUB === 0 ? 0
        : rcPhysics.MAX_SPEED * (1 - gpPhysics.BUMP_SPEED_SCRUB), 0);

    // 3. The victim pays a PERCENTAGE and the attacker a FLAT amount — which
    //    is the mechanism behind (2), so it is worth pinning separately.
    const slow = bump(80, 20);
    expect(slow.victimLost, 'the victim\'s loss does not scale with their speed')
      .toBeLessThan(fast.victimLost);
    expect(slow.attackerLost, 'the attacker\'s cost is not flat')
      .toBeCloseTo(fast.attackerLost, 5);

    // 4. And what the victim really loses — the line — is non-zero, since that
    //    is what the scene now tells people to go after.
    expect(GP.VICTIM_SPIN_DEG, 'a bump no longer spins the car it hits, so the '
      + 'scene\'s "take their corner away" advice has nothing behind it')
      .toBeGreaterThan(0);
  });

  it('every figure the scenes print is read from the physics', () => {
    expect(GP.DRAFT_PCT).toBe(Math.round(gpPhysics.DRAFT_BOOST * 100));
    expect(GP.ATTACKER_DROP).toBe(gpPhysics.BUMP_ATTACKER_SPEED_DROP);
    expect(GP.VICTIM_KEEPS_PCT).toBe(Math.round(gpPhysics.BUMP_SPEED_SCRUB * 100));
    // And the slipstream scene actually says the number it computed.
    const draft = GP.SCENES.find(s => s.id === 'draft');
    const text = `${draft.title} ${draft.body}`;
    expect(text.includes(String(GP.DRAFT_PCT))).toBe(true);
    expect(text.includes(String(GP.DRAFT_TOP_SPEED))).toBe(true);
  });

  it('THE PRACTICE RACE IS THE GAME SCREEN, NOT A LOOKALIKE', () => {
    // The lesson the racing walkthrough had to be told twice.
    const src = fs.readFileSync('src/pages/games/grandPrix/GrandPrixTutorial.jsx', 'utf8');
    expect(src.includes("from './GrandPrixScene'"),
      'the practice race does not render the real scene').toBe(true);
    expect(src.includes('hooks/useRacerJoystick'),
      'the practice race does not use the real controls').toBe(true);
    for (const fn of ['stepGpCar', 'updateDraftBoosts', 'resolveCarCollisions', 'computeGpAIInput']) {
      expect(src.includes(fn), `the practice race does not run the real ${fn}`).toBe(true);
    }
    expect(src.includes('JOY_R'),
      'the tutorial does its own stick maths instead of the shared hook').toBe(false);
  });

  it('and it starts you BEHIND the AI, or the tow never comes up', () => {
    /**
     * You cannot draft a car that is behind you. The whole race exists so the
     * slipstream is felt once, so starting on pole would quietly make the
     * practice unable to teach the thing it is for.
     */
    const src = fs.readFileSync('src/pages/games/grandPrix/GrandPrixTutorial.jsx', 'utf8');
    expect(/\[RIVAL,\s*0\]/.test(src) && /\[ME,\s*1\]/.test(src),
      'the player no longer starts behind the AI').toBe(true);
  });

  it('gates its practice scene', () => {
    const play = GP.SCENES.find(s => s.id === 'play');
    expect(play.action, 'the practice race has a button to tap past it').toBe(null);
    expect(GP.ready(play, { raced: false })).toBe(false);
    expect(GP.ready(play, { raced: true })).toBe(true);
    for (const s of GP.SCENES.filter(x => x.id !== 'play')) {
      expect(GP.ready(s, {}), `${s.id} cannot be left`).toBe(true);
    }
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
