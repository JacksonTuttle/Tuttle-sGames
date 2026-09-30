/**
 * escapeTrials.test.js — which minigame a road deals, and how hard it is.
 *
 * "People are getting way too used to the same pick the lock game", and then:
 * "harder roads = harder mini games". Both are claims about the PICKER rather
 * than about any one trial, so this is where they are pinned. The trials
 * themselves are components; what can be got wrong without a screen is the
 * draw, and the draw is what decides whether a Short Trip ever hands somebody
 * the grand-road trial.
 */
import { describe, it, expect } from 'vitest';
import {
  TRIALS, TRIAL_IDS, trialById, bandForRisk, pickTrials,
  mashTarget, oddOneOut, dodgeSide, steadyBand, bubbleCount, ringTiming,
  crabField, tumblerSpeeds, memoryChain, knotLayout, KNOT_STRANDS, KNOT_MS, KNOT_COLS, currentRun,
  TUMBLER_PIN, TUMBLER_SLOT, TUMBLER_CATCH, pinTopPct,
  ROCK_FROM, ROCK_TO, ROCK_H, SWIMMER_AT, ROCK_CROSS, rockTopPct,
} from '../../utils/turtle/escapeTrials';
import fs from 'node:fs';
import { QUEST_TIERS } from '../../utils/turtle/turtle';

/** Every roll a picker could be handed, coarsely. */
const rolls = (a, b, c) => [a, b, c];

describe('the set of trials', () => {
  it('IS TWELVE, WITH NO DUPLICATE IDS', () => {
    // The ask was "10 more" beside the lockpick; the twelfth is the third
    // band-1 trial the picker turned out to need - see the case below that
    // caught an easy road dealing a harder trial than its band.
    expect(TRIALS).toHaveLength(12);
    expect(new Set(TRIAL_IDS).size).toBe(12);
    expect(TRIAL_IDS).toContain('lockpick');
  });

  it('every trial has a hardness band, a name and a blurb', () => {
    // The blurb is the only instruction a player gets before a trial they have
    // never seen, mid-rescue, with the haul on the line. One missing reads as
    // the game having lost its nerve at exactly the wrong moment.
    for (const t of TRIALS) {
      expect(t.hardness, `${t.id} hardness`).toBeGreaterThanOrEqual(1);
      expect(t.hardness, `${t.id} hardness`).toBeLessThanOrEqual(5);
      expect(t.name.length, `${t.id} name`).toBeGreaterThan(2);
      expect(t.blurb.length, `${t.id} blurb`).toBeGreaterThan(10);
    }
  });

  it('SPREADS ACROSS THE BANDS, so there is something to pick at every road', () => {
    // A set that is all band 3 makes bandForRisk decorative: every road would
    // deal the same three trials and the "harder roads" half of the ask would
    // be a comment rather than a behaviour.
    const byBand = {};
    for (const t of TRIALS) byBand[t.hardness] = (byBand[t.hardness] || 0) + 1;
    for (let band = 1; band <= 5; band += 1) {
      expect(byBand[band] || 0, `band ${band} is empty`).toBeGreaterThanOrEqual(1);
    }
  });

  it('falls back to a real trial for an id that does not exist', () => {
    // A rescue must never dead-end on a missing trial: the attempt is already
    // spent by the time this is read.
    expect(trialById('no-such-trial')).toBe(TRIALS[0]);
  });
});

describe('harder roads, harder trials', () => {
  it('BANDS EVERY ROAD ON THE BOARD, low to high', () => {
    const band = (id) => bandForRisk(QUEST_TIERS.find(t => t.id === id).risk);
    expect(band('short'), 'the gentlest road is not band 1').toBe(1);
    expect(band('reef')).toBe(1);
    expect(band('day')).toBe(2);
    expect(band('epic')).toBe(4);
    // The grand roads, whose whole design is that being captured should
    // frighten you.
    expect(band('odyssey')).toBe(5);
    expect(band('sunless')).toBe(5);
    expect(band('leviathan')).toBe(5);
  });

  it('NEVER RISES AS THE ROAD GETS SAFER', () => {
    // Read off `risk` rather than a list of ids precisely so this holds for a
    // road nobody has written yet.
    const sorted = [...QUEST_TIERS].sort((a, b) => a.risk - b.risk);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(bandForRisk(sorted[i].risk), `${sorted[i].id} after ${sorted[i - 1].id}`)
        .toBeGreaterThanOrEqual(bandForRisk(sorted[i - 1].risk));
    }
  });

  it('NEVER DEALS A HARDER TRIAL THAN THE ROAD, on any roll', () => {
    // The failure that would make an easy road feel broken: a Short Trip
    // handing somebody Against the Current because band 1 ran out of trials.
    for (const tier of QUEST_TIERS) {
      const band = bandForRisk(tier.risk);
      for (let r = 0; r < 20; r += 1) {
        const picked = pickTrials(tier.risk, rolls(r / 20, (r * 7 % 20) / 20, (r * 13 % 20) / 20));
        for (const id of picked) {
          expect(trialById(id).hardness, `${tier.id} dealt ${id}`).toBeLessThanOrEqual(band);
        }
      }
    }
  });

  it('WARMS UP: the first trial is never harder than the ones after it', () => {
    // The lockpick's own zones shrink lock by lock, and three trials of flat
    // difficulty would have thrown that tension away.
    for (const tier of QUEST_TIERS) {
      for (let r = 0; r < 10; r += 1) {
        const [a, b, c] = pickTrials(tier.risk, rolls(r / 10, (r * 3 % 10) / 10, (r * 7 % 10) / 10))
          .map(id => trialById(id).hardness);
        expect(a, `${tier.id} opened harder than it continued`).toBeLessThanOrEqual(Math.max(b, c));
      }
    }
  });
});

describe('the draw itself', () => {
  it('IS THREE, AND NEVER THE SAME TRIAL TWICE IN ONE CAPTURE', () => {
    // The whole complaint was repetition. Drawing independently would repeat
    // inside a single rescue better than one attempt in five.
    for (const tier of QUEST_TIERS) {
      for (let r = 0; r < 25; r += 1) {
        const picked = pickTrials(tier.risk, rolls((r % 5) / 5, (r % 7) / 7, (r % 11) / 11));
        expect(picked).toHaveLength(3);
        expect(new Set(picked).size, `${tier.id} dealt a repeat: ${picked.join(', ')}`).toBe(3);
      }
    }
  });

  it('DEALS DIFFERENT HANDS FOR DIFFERENT ROLLS, or it is one game again', () => {
    const hands = new Set();
    for (let r = 0; r < 30; r += 1) {
      hands.add(pickTrials(1.0, rolls(r / 30, (r * 11 % 30) / 30, (r * 17 % 30) / 30)).join(','));
    }
    expect(hands.size, 'every capture on this road deals the same three').toBeGreaterThan(3);
  });

  it('survives junk rolls rather than dealing nothing', () => {
    // The caller owns the randomness, so the caller can hand it anything.
    for (const bad of [[], [null, undefined, NaN], [-1, 2, 99], ['a', 'b', 'c']]) {
      const picked = pickTrials(1.0, bad);
      expect(picked).toHaveLength(3);
      for (const id of picked) expect(TRIAL_IDS).toContain(id);
    }
  });
});

describe('each trial gets harder with the band', () => {
  /**
   * One case per trial, all asserting the same direction: band 5 must ask more
   * than band 1. Without this a trial can be wired into the set at hardness 5
   * while playing exactly as it does at hardness 1 — which is the quiet way
   * "harder roads = harder mini games" becomes untrue for one of eleven.
   */
  it('the rope wants more taps', () => {
    expect(mashTarget(5).taps).toBeGreaterThan(mashTarget(1).taps);
  });

  it('EVERY BAND HAS THREE TRIALS TO DRAW FROM, which is what a capture needs', () => {
    // Three locks, no repeats. A band with fewer than three distinct trials at
    // or below it cannot fill a capture without reaching for a harder one -
    // which is exactly how "short dealt lockpick" happened.
    for (let band = 1; band <= 5; band += 1) {
      const pool = TRIALS.filter(t => t.hardness <= band);
      expect(pool.length, `band ${band} can only draw ${pool.length}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('the trapper looks both ways, and never a third way', () => {
    expect(dodgeSide(1, 0.2)).toBe('left');
    expect(dodgeSide(1, 0.8)).toBe('right');
    for (const roll of [0, 0.5, 0.999999, 1, -1, NaN]) {
      expect(['left', 'right'], `roll ${roll}`).toContain(dodgeSide(1, roll));
    }
  });

  it('the grid gets bigger, and the odd one stays inside it', () => {
    expect(oddOneOut(5, 0.5).count).toBeGreaterThan(oddOneOut(1, 0.5).count);
    for (let h = 1; h <= 5; h += 1) {
      for (const roll of [0, 0.5, 0.999999, 1, 2]) {
        const { count, odd } = oddOneOut(h, roll);
        expect(odd, `h${h} roll ${roll}`).toBeGreaterThanOrEqual(0);
        expect(odd, `h${h} roll ${roll}`).toBeLessThan(count);
      }
    }
  });

  it('the steady band narrows, and never runs off either end', () => {
    expect(steadyBand(5, 0.5).width).toBeLessThan(steadyBand(1, 0.5).width);
    for (let h = 1; h <= 5; h += 1) {
      for (const roll of [0, 0.5, 1]) {
        const b = steadyBand(h, roll);
        expect(b.lo, `h${h}`).toBeGreaterThanOrEqual(0);
        expect(b.hi, `h${h}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('the bubbles flash for less time, and the answers include the truth', () => {
    expect(bubbleCount(5, 0.5).ms).toBeLessThan(bubbleCount(1, 0.5).ms);
    for (let h = 1; h <= 5; h += 1) {
      for (const roll of [0, 0.3, 0.7, 0.999999]) {
        const q = bubbleCount(h, roll);
        expect(q.options, `h${h} roll ${roll}`).toContain(q.real);
        expect(q.real).toBeGreaterThan(0);
      }
    }
  });

  it('the ring closes faster and forgives less', () => {
    expect(ringTiming(5).ms).toBeLessThan(ringTiming(1).ms);
    expect(ringTiming(5).slack).toBeLessThan(ringTiming(1).slack);
    expect(ringTiming(5).slack, 'the hardest ring cannot be hit at all').toBeGreaterThan(0);
  });

  it('BUT NEVER BELOW A WINDOW A HUMAN CAN HIT — the ring felt broken at 50ms', () => {
    /**
     * "This one feels broken." The window used to be a FRACTION of a close
     * that was itself shrinking, so the two multiplied: 50ms either side on a
     * grand road, which is about the jitter in a deliberate tap on a phone.
     * That is a coin flip, and a coin flip dressed as a minigame is what this
     * whole set exists not to be.
     *
     * Ninety milliseconds is the floor because it is comfortably above that
     * jitter; it is asserted in MILLISECONDS because a ratio hides exactly the
     * multiplication that caused this.
     */
    for (let h = 1; h <= 5; h += 1) {
      const t = ringTiming(h);
      expect(t.windowMs, `band ${h} window`).toBeGreaterThanOrEqual(90);
      // And the derived fraction still describes the same window.
      expect(t.slack * t.ms, `band ${h} fraction`).toBeCloseTo(t.windowMs, 6);
      // Long enough to SEE it coming, too - the ring is the only warning.
      expect(t.ms, `band ${h} close`).toBeGreaterThanOrEqual(1400);
    }
  });

  it('the crab field gets busier and shorter', () => {
    expect(crabField(5).crabs).toBeGreaterThan(crabField(1).crabs);
    expect(crabField(5).ms).toBeLessThan(crabField(1).ms);
    expect(crabField(1).fish, 'a field with no fish cannot be won').toBeGreaterThan(0);
  });

  it('the tumblers fall faster, all three of them', () => {
    const easy = tumblerSpeeds(1);
    const hard = tumblerSpeeds(5);
    expect(hard).toHaveLength(3);
    hard.forEach((s, i) => expect(s, `pin ${i}`).toBeGreaterThan(easy[i]));
  });

  it('the chain gets longer, and every link is a real tile', () => {
    expect(memoryChain(5, [0.5]).length).toBeGreaterThan(memoryChain(1, [0.5]).length);
    for (let h = 1; h <= 5; h += 1) {
      for (const tile of memoryChain(h, [0, 0.2, 0.4, 0.6, 0.8, 0.999999, 1, -1])) {
        expect(tile, `h${h}`).toBeGreaterThanOrEqual(0);
        expect(tile, `h${h}`).toBeLessThan(6);
      }
    }
  });

  it('THE KNOT IS 25 STRANDS AND STAYS A PERMUTATION OF THEM', () => {
    // Every number exactly once, or the knot cannot be untied at all: a
    // missing 14 is a trial nobody can finish and a duplicated 14 is one that
    // ends on a tap that looked right.
    const layout = knotLayout(Array.from({ length: KNOT_STRANDS }, (_, i) => (i * 37 % 100) / 100));
    expect(layout).toHaveLength(KNOT_STRANDS);
    expect([...layout].sort((a, b) => a - b))
      .toEqual(Array.from({ length: KNOT_STRANDS }, (_, i) => i + 1));
    expect(KNOT_STRANDS).toBe(25);
    // The grid has to be able to hold them in whole rows, or the last row is a
    // ragged one and the scatter reads as a mistake.
    expect(KNOT_STRANDS % KNOT_COLS, 'the last row of the knot is ragged').toBe(0);
  });

  it('IS NEVER LAID OUT IN LINE FROM 1 TO 25, which is the whole ask', () => {
    /**
     * "Don't make it so easy where it is all in line from 1-25."
     *
     * The old knot ALWAYS was. It shuffled hidden strand ids and then drew
     * them in that order with the label `i + 1`, so the shuffle changed only
     * what nobody could see and the numbers ran left to right every single
     * time. The trial was "press the buttons in order".
     *
     * Two things are checked. The sorted layout is refused outright, including
     * from the degenerate rolls a seeded caller hands over. And across many
     * real shuffles the numbers must genuinely move about, rather than the
     * scatter being one swap away from a queue.
     */
    expect(knotLayout([]), 'rolls of zero laid the knot out in order')
      .not.toEqual(Array.from({ length: KNOT_STRANDS }, (_, i) => i + 1));
    expect(knotLayout(Array.from({ length: KNOT_STRANDS }, () => 0.999999)))
      .not.toEqual(Array.from({ length: KNOT_STRANDS }, (_, i) => i + 1));

    // How far a number sits from where it would be in a queue, averaged. A
    // real shuffle of 25 moves things about eight cells on average; anything
    // near zero is a list that is still basically in order.
    let drift = 0;
    const runs = 200;
    for (let r = 0; r < runs; r += 1) {
      const layout = knotLayout(Array.from({ length: KNOT_STRANDS }, () => Math.random()));
      for (let cell = 0; cell < layout.length; cell += 1) {
        drift += Math.abs(layout[cell] - (cell + 1));
      }
    }
    const perCell = drift / (runs * KNOT_STRANDS);
    expect(perCell, `numbers sit ${perCell.toFixed(1)} cells from sorted on average`)
      .toBeGreaterThan(5);
  });

  it('GIVES THE WHOLE KNOT TWENTY SECONDS, and says so in one place', () => {
    /**
     * The limit the whole trial turns on, pinned with its arithmetic on the
     * record. It shipped at ten seconds - 400ms a number, which is faster than
     * the visual search on a scattered 5x5 grid and was failed by everybody
     * every time - and was raised to twenty, which is 800ms a number and lands
     * at the fast end of what a person actually manages rather than past it.
     */
    expect(KNOT_MS).toBe(20000);
    expect(KNOT_MS / KNOT_STRANDS).toBe(800);
    // The floor the ten-second version fell through: a number has to be worth
    // more time than it takes to find one, or the trial is not a trial.
    expect(KNOT_MS / KNOT_STRANDS, 'below the time it takes to FIND a number')
      .toBeGreaterThan(500);
  });

  it('the current runs faster through a narrower gap', () => {
    expect(currentRun(5).speed).toBeGreaterThan(currentRun(1).speed);
    expect(currentRun(5).gap).toBeLessThan(currentRun(1).gap);
    expect(currentRun(5).gap, 'the hardest gap is too narrow to swim through')
      .toBeGreaterThan(0.15);
  });
});

/**
 * ── "THESE ARE THE GAMES THAT DON'T WORK" ───────────────────────────────────
 *
 * Three screenshots: Against the current sitting still, Three tumblers with
 * two lives already gone, and Close the ring shouting "Now!" at a ring nowhere
 * near the mark. Two of the three were geometry and one was a sentence, and
 * all three are the same failure this repo keeps finding - the model was right
 * and the pixels were not.
 *
 * These cases pin the NUMBERS. The pixels themselves were measured in Chromium
 * (the rock row spans y 130-155 of the stage against the swimmer's 127-159; it
 * used to span 27-53), because jsdom cannot see any of this.
 */
describe('the trials a player said did not work', () => {
  it('BRINGS THE ROCKS DOWN PAST THE SWIMMER, not 26px across the top', () => {
    /**
     * The row was moved with translateY(P%), and a percentage in a transform
     * is a percentage of the ELEMENT - 26px - rather than of the 170px stage.
     * It also ran 100% -> 0%, which is upwards. So the rocks shuffled a couple
     * of centimetres along the top edge while the turtle sat at the bottom,
     * and the collision was judged where nobody could see it.
     *
     * Asserted on the travel actually covering him, which is the thing that
     * was false: a row must start above the stage, end below it, and be level
     * with the swimmer somewhere in between.
     */
    expect(rockTopPct(0), 'the row starts on screen').toBeLessThan(0);
    expect(rockTopPct(1), 'the row stops before the bottom').toBeGreaterThan(100);
    expect(ROCK_TO - ROCK_FROM, 'the row barely travels').toBeGreaterThan(100);

    // And the judging moment is the moment it is ON him, not before he is
    // reached. Sabotage: put 0.5 back in Current.jsx and the row is still
    // 44 percent of the stage above him when the game decides.
    const middleAtCross = rockTopPct(ROCK_CROSS) + ROCK_H / 2;
    expect(middleAtCross, 'the rocks are judged somewhere other than on him')
      .toBeCloseTo(SWIMMER_AT, 6);
    expect(ROCK_CROSS).toBeGreaterThan(0);
    expect(ROCK_CROSS).toBeLessThan(1);
  });

  it('GIVES THE TUMBLER CATCH LONGER THAN A HUMAN REACTION, at every band', () => {
    /**
     * THE NUMBER THAT MADE THIS UNWINNABLE. The slot was the bottom 22% and
     * the fastest pin fell at 1.8 lengths a second, so the window was 122ms.
     * Reaction to a visual cue is 200-250ms, so the pin could only be caught
     * by pressing before it arrived - three times running, at three different
     * speeds, with no rhythm to learn. Two of three lives in the screenshot.
     *
     * 250ms is the floor here rather than 200: at exactly reaction time a
     * player hits it about half the time, and half of a half of a half is not
     * a trial, it is a tax.
     */
    const REACTION_MS = 250;
    const windows = [];
    for (let h = 1; h <= 5; h += 1) {
      for (const speed of tumblerSpeeds(h)) {
        const ms = ((1 - TUMBLER_CATCH) / speed) * 1000;
        expect(ms, `band ${h}, a pin at ${speed}/s gives ${Math.round(ms)}ms`)
          .toBeGreaterThan(REACTION_MS);
        windows.push({ h, ms });
      }
    }
    // Still harder on a rougher road, or "harder roads = harder mini games"
    // stopped being true the moment this was made fair.
    const worst = (h) => Math.min(...windows.filter(w => w.h === h).map(w => w.ms));
    expect(worst(5), 'band 5 is no tighter than band 1').toBeLessThan(worst(1));
  });

  it('KEEPS THE PIN IN SIGHT FOR THE WHOLE WINDOW', () => {
    // The fall ran the pin's TOP edge to the bottom of the shaft, so the last
    // third of the catchable window happened with the pin behind
    // `overflow: hidden` - pressing on something no longer on screen.
    expect(pinTopPct(1) + TUMBLER_PIN, 'the pin ends up past the floor')
      .toBeLessThanOrEqual(100);
    // And it is inside the green from the first moment the catch is allowed.
    expect(pinTopPct(TUMBLER_CATCH), 'the catch opens before the pin is in the slot')
      .toBeGreaterThanOrEqual(100 - TUMBLER_SLOT - 0.000001);
  });

  it('THE STYLESHEET AGREES WITH ALL THREE LENGTHS', () => {
    /**
     * The catch was 0.78 in JavaScript and the slot was 22% in CSS: two
     * unrelated numbers for one band, so the moment the game accepted and the
     * moment the player could see were never the same moment and nothing said
     * so. Every length these trials judge on is now read back out of the
     * stylesheet.
     */
    const css = fs.readFileSync('src/pages/games/turtle/TurtleTycoon.css', 'utf8');
    const pct = (sel, prop) => {
      const block = new RegExp(`\\${sel}\\s*\\{[^}]*\\}`).exec(css);
      expect(block, `${sel} is not in the stylesheet`).toBeTruthy();
      const m = new RegExp(`${prop}:\\s*([\\d.]+)%`).exec(block[0]);
      expect(m, `${sel} has no ${prop} in percent`).toBeTruthy();
      return Number(m[1]);
    };
    expect(pct('.tt-trial-slot', 'height'), 'the slot drifted from TUMBLER_SLOT')
      .toBe(TUMBLER_SLOT);
    expect(pct('.tt-trial-pin', 'height'), 'the pin drifted from TUMBLER_PIN')
      .toBe(TUMBLER_PIN);
    expect(pct('.tt-trial-rocks', 'height'), 'the rock row drifted from ROCK_H')
      .toBe(ROCK_H);
  });

  it('LEAVES THE RING A WINDOW WORTH AIMING AT', () => {
    // Close the ring was not mis-drawn - its line simply said "Now!" for the
    // whole close, which is a separate case in trialSay.test.jsx. What is
    // checked here is that the window it says that about is a real one.
    for (let h = 1; h <= 5; h += 1) {
      const t = ringTiming(h);
      expect(t.windowMs * 2, `band ${h} gives ${t.windowMs * 2}ms to tap in`)
        .toBeGreaterThan(180);
    }
  });
});
