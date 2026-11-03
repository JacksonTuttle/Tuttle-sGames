/**
 * eggHintInRules.test.jsx — the easter egg's step-two combo, hidden in a page
 * about Bolt Towers.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Can we put the step 2 combo in here. This is in the Turtle Warfare how to
 * play. Only show this after someone has completed step one. Tell them the
 * combo after the word fight."
 *
 * Two things have to hold at once and they pull against each other:
 *
 *   · SOMEBODY WHO HAS STARTED THE EGG MUST FIND IT. The toast after step one
 *     says "tell your friends about it" and nothing else, so this page is the
 *     only thing in the game that says which four tabs, in which order.
 *   · NOBODY ELSE MAY EVER SEE IT. A rules page that mentions a secret to the
 *     whole family is not a secret, and this is the most-read reference page
 *     in the game.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { WarfareRules } from '../../../pages/games/warfare/WarfareHowToPlay';
import {
  noteEggStep, __resetEggProgress, EGG_SEQUENCE, EGG_STEP_ENDS, eggStepTaps,
} from '../../../utils/easterEgg';

const show = () => render(<MemoryRouter><WarfareRules /></MemoryRouter>);
const body = () => document.body.textContent;
const hint = () => document.querySelector('.golf-howto-egg');

/** Step one: five taps of the dealer voice. */
const stepOne = () => act(() => { for (let i = 0; i < 5; i++) noteEggStep('sound'); });
/** And step two after it. */
const stepTwo = () => act(() => {
  for (const t of EGG_SEQUENCE.slice(EGG_STEP_ENDS[0], EGG_STEP_ENDS[1])) noteEggStep(t);
});

beforeEach(() => { __resetEggProgress(); });
afterEach(() => { __resetEggProgress(); });

describe('to everybody else', () => {
  it('IS NOT THERE AT ALL', () => {
    /**
     * The whole page renders for every player who taps "?" on Turtle Warfare.
     * If the combo were in the markup and merely hidden, anybody could read it
     * out of the DOM — and more to the point, it would be in the bundle string
     * the same way, which it is, so the real guard is that it does not RENDER.
     *
     * Sabotage: drop the `if (!show) return null` and this fails.
     */
    show();
    expect(hint(), 'the step-two combo is on screen for somebody who never started')
      .toBeNull();
    for (const tab of eggStepTaps(2)) {
      expect(body(), `the rules page names the ${tab} tab unprompted`)
        .not.toMatch(new RegExp(`Friends.{0,40}${tab}`));
    }
  });

  it('and not after one stray tap of the roulette sound either', () => {
    // Four is not five. Somebody turning the dealer voice on and off twice
    // must not be handed a secret.
    act(() => { for (let i = 0; i < 4; i++) noteEggStep('sound'); });
    show();
    expect(hint()).toBeNull();
  });
});

describe('to somebody who has done step one', () => {
  it('SPELLS OUT THE COMBO, IN ORDER', () => {
    stepOne();
    show();
    expect(hint(), 'somebody who started the egg is told nothing').toBeTruthy();
    expect(body()).toMatch(/Friends/);
    expect(body(), 'the combo is not in the order the sequence wants')
      .toContain(eggStepTaps(2).join(', '));
  });

  it('and the combo is READ OUT OF THE SEQUENCE, not typed beside it', () => {
    /**
     * A hint that says "Add, Stats, Requests, Friends, Add" while the sequence
     * wants something else is worse than no hint: the player follows it, the
     * run dies on the first wrong tap, and the thing that lied is the thing
     * that was meant to help.
     *
     * Sabotage: replace eggStepTaps(2) with a literal list in the component
     * and this fails — the source carries no such list.
     */
    const src = readFileSync('src/pages/games/warfare/WarfareHowToPlay.jsx', 'utf8');
    expect(src).toContain('eggStepTaps(2)');
    expect(src, 'the tab names are typed into the rules page')
      .not.toMatch(/'(Add|Stats|Requests)'/);
    expect(eggStepTaps(2)).toEqual(['Add', 'Stats', 'Requests', 'Friends', 'Add']);
  });

  it('SITS AFTER THE DEFENCES PARAGRAPH, where it was asked for', () => {
    // "Tell them the combo after the word fight." The paragraph it follows
    // ends "...loses to half the roster without a fight."
    stepOne();
    const { container } = show();
    const text = container.textContent;
    const fight = text.indexOf('without a fight');
    const combo = text.indexOf(eggStepTaps(2).join(', '));
    expect(fight, 'the defences paragraph has gone').toBeGreaterThan(-1);
    expect(combo, 'the combo is not after the word fight').toBeGreaterThan(fight);
  });

  it('says the clock is gone, because that is what makes the detour safe', () => {
    // Reading a rules page used to cost the run. The hint would have been a
    // trap rather than a help while the one-minute window existed.
    stepOne();
    show();
    expect(body()).toMatch(/nothing here is on a clock|take as long as you like/i);
  });
});

describe('once they have done step two', () => {
  it('GOES AWAY, rather than telling them to do it again', () => {
    // A hint for a step already finished is an instruction to repeat it, and
    // repeating `friends:add` from position 10 is a wrong tap that kills the
    // run this page just helped them build.
    stepOne();
    stepTwo();
    show();
    expect(hint(), 'the step-two hint is still up after step two').toBeNull();
  });

  it('BUT SURVIVES A FUMBLE, because they are still on step two', () => {
    /**
     * This case used to assert the opposite, and the opposite used to be
     * right: a wrong tap cost the whole run, so somebody back at zero had no
     * business being shown step two's combo.
     *
     * Steps are banked now — "if someone gets step 1 but messes up on step 2,
     * they do not have to redo step 1". So a fumble leaves them at the start
     * of step two, which is exactly when this hint is worth most: they have
     * just got it wrong and come looking for the order again. Taking it away
     * at that moment would be the cruellest possible time.
     */
    stepOne();
    act(() => { noteEggStep('friends:add'); noteEggStep('shop:inventory'); });
    show();
    expect(hint(), 'a fumble in step two took the step-two hint away').toBeTruthy();
    expect(body()).toContain(eggStepTaps(2).join(', '));
  });
});
