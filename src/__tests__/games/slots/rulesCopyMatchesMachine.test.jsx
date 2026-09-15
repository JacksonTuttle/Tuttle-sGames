/**
 * rulesCopyMatchesMachine.test.jsx — the machine says what it pays.
 *
 * THE BUG THIS EXISTS FOR: free spins used to pay triple. They were cut to
 * double, and the sign over the reels and the rules card both went on saying
 * TRIPLED. The retrigger list went stale the same way — it promised +6/+10/+15
 * extra spins long after the table had been rebalanced to +5/+8/+12.
 *
 * Nobody notices, because the numbers agree with each other on the page and
 * disagree only with the code. That is exactly the drift a test is for: a
 * player reading the rules card was being told they were owed more than the
 * machine was ever going to give them, which is not a typo, it is a false
 * advertisement of the odds.
 *
 * So the copy is generated from the constants now, and this checks that the
 * generated copy really does carry the live numbers — that the wiring is
 * connected, not just present.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SlotsRules } from '../../../pages/games/slots/SlotsHowToPlay';
import {
  FREE_SPINS_COUNT, FREE_SPIN_WIN_MULT, FREE_SPIN_WIN_WORD,
  RETRIGGER_TABLE, RETRIGGER_TURTLES, PAYTABLE, JACKPOT_TIER_MULT, tierAmount, BET_OPTIONS,
  BONUS_BUY_MULT, COIN_BUY_MULT, BOOST_COST_MULT, JACKPOT_FULL_ODDS_BET,
  JACKPOT_MIN_ODDS_SHARE,
} from '../../../pages/games/slots/utils/gameLogic';
import {
  JACKPOT_BASE, JACKPOT_GROWTH_PER_DAY, JACKPOT_CAP,
} from '../../../utils/casino/slotsJackpot';

vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: null } }));

const text = () => document.body.textContent.replace(/\s+/g, ' ');

describe('the rules card against the machine it describes', () => {
  it('NAMES THE MULTIPLIER FREE SPINS ACTUALLY PAY', () => {
    render(<SlotsRules />);
    expect(FREE_SPIN_WIN_WORD, 'the word does not match the multiplier')
      .toBe({ 2: 'DOUBLED', 3: 'TRIPLED', 4: 'QUADRUPLED' }[FREE_SPIN_WIN_MULT]);
    expect(text()).toContain(FREE_SPIN_WIN_WORD);
  });

  it('DOES NOT STILL PROMISE THE OLD MULTIPLIER', () => {
    // The inverted half. Containing the right word proves nothing on its own —
    // a card that said "DOUBLED (was TRIPLED)" would pass the check above.
    render(<SlotsRules />);
    const stale = Object.entries({ 2: 'DOUBLED', 3: 'TRIPLED', 4: 'QUADRUPLED' })
      .filter(([mult]) => Number(mult) !== FREE_SPIN_WIN_MULT)
      .map(([, word]) => word);
    for (const word of stale) {
      expect(text(), `the card still says wins are ${word}`).not.toContain(word);
    }
  });

  it('LISTS THE RETRIGGER TOP-UPS THE TABLE ACTUALLY GIVES', () => {
    render(<SlotsRules />);
    const body = text();
    for (const [turtles, extra] of Object.entries(RETRIGGER_TABLE)) {
      const label = Number(turtles) === RETRIGGER_TURTLES
        ? `${turtles} turtles = +${extra} spins` : `${turtles} = +${extra}`;
      expect(body, `the retrigger list is missing "${label}"`).toContain(label);
    }
  });

  it('DOES NOT LIST A TOP-UP THE TABLE DOES NOT GIVE', () => {
    // The half that catches a stale hand-typed list surviving alongside a
    // generated one. Every "N = +M" on the card has to be in the table.
    render(<SlotsRules />);
    const claims = [...text().matchAll(/(\d)(?: turtles)? = \+(\d+)/g)];
    expect(claims.length, 'no retrigger list rendered at all')
      .toBe(Object.keys(RETRIGGER_TABLE).length);
    for (const [, turtles, extra] of claims) {
      expect(RETRIGGER_TABLE[turtles], `the card promises +${extra} for ${turtles} turtles`)
        .toBe(Number(extra));
    }
  });

  it('NAMES THE NUMBER OF FREE SPINS THE BONUS ACTUALLY AWARDS', () => {
    render(<SlotsRules />);
    expect(screen.getByText(`${FREE_SPINS_COUNT} FREE SPINS`)).toBeTruthy();
  });

  it('PRINTS THE PAYTABLE THE MACHINE ACTUALLY PAYS', () => {
    // The card advertised the pre-rebalance table: 30×/100×/250× on the chest
    // where the machine pays 28/90/225, and so on down every row.
    render(<SlotsRules />);
    const rows = [...document.querySelectorAll('.golf-card-table tbody tr')]
      .map(tr => [...tr.querySelectorAll('td')].map(td => td.textContent));
    const payRows = rows.filter(cells => cells.length === 4 && /×/.test(cells[1]));
    expect(payRows.length, 'no paytable rendered').toBe(6);

    // Every printed multiplier has to be somewhere in PAYTABLE for that count,
    // and every symbol's row has to be printed.
    const printed = new Set(payRows.flatMap(([, a, b, c]) => [a, b, c]));
    for (const [sym, byCount] of Object.entries(PAYTABLE)) {
      for (const count of [3, 4, 5]) {
        expect(printed, `the card never prints ${sym}'s ${count}-in-a-row payout`)
          .toContain(`${byCount[count]}×`);
      }
    }
    // And nothing printed that the machine does not pay.
    const real = new Set(Object.values(PAYTABLE)
      .flatMap(byCount => [3, 4, 5].map(c => `${byCount[c]}×`)));
    for (const value of printed) {
      expect(real, `the card advertises a ${value} payout the machine never pays`)
        .toContain(value);
    }
  });

  it('PRINTS THE JACKPOT PRIZES THE MACHINE ACTUALLY PAYS', () => {
    render(<SlotsRules />);
    const body = text();
    // Multiples of the bet now, with the top-bet figure beside each so the
    // card still answers "how much is that, actually".
    const maxBet = Math.max(...BET_OPTIONS);
    for (const [tier, mult] of Object.entries(JACKPOT_TIER_MULT)) {
      expect(body, `the ${tier} multiple is not on the card`).toContain(`${mult}× your bet`);
      expect(body, `the ${tier} top-bet prize is not on the card`)
        .toContain(tierAmount(tier, maxBet).toLocaleString());
    }
    // The old amounts, which the card went on advertising long after the tiers
    // were cut. Any of them still present means a stale number survived.
    // Read from the PRIZE TABLE's cells, not the whole card: the Coin Bonus
    // prose legitimately says "that single pick is 5,000 coins", and the coin
    // mark beside a prize is an SVG now rather than the emoji this used to
    // key on, so "amount followed by the emoji" no longer exists to match.
    const cells = [...document.querySelectorAll('td')].map(td => td.textContent.trim());
    for (const stale of ['2,000', '5,000', '20,000', '15,000', '30,000', '50,000']) {
      if (Object.keys(JACKPOT_TIER_MULT).some(t => tierAmount(t, maxBet).toLocaleString() === stale)) continue;
      expect(cells.some(c => c.startsWith(stale) || c.includes(`/ ${stale}`)),
        `the prize table still advertises a ${stale} jackpot prize`).toBe(false);
    }
  });

  it('PRINTS THE PRICES THE BUY BUTTONS ACTUALLY CHARGE', () => {
    render(<SlotsRules />);
    const body = text();
    expect(body, 'the Buy Bonus price is wrong').toContain(`Buy Bonus (${BONUS_BUY_MULT}× bet)`);
    expect(body, 'the Buy Coins price is wrong').toContain(`Buy Coins (${COIN_BUY_MULT}× bet)`);
    expect(body, 'the Boost price is wrong').toContain(`Boost (${BOOST_COST_MULT}× bet per spin)`);
  });

  it('DESCRIBES THE JACKPOT ODDS SCALING IT ACTUALLY USES', () => {
    render(<SlotsRules />);
    const body = text();
    expect(body, 'the full-odds bet is wrong')
      .toContain(`top bet (${JACKPOT_FULL_ODDS_BET})`);
    // "a twentieth" — spelled out, so it is checked against the share itself.
    expect(Math.round(1 / JACKPOT_MIN_ODDS_SHARE), 'the floor is no longer a twentieth').toBe(20);
    expect(body).toMatch(/twentieth of\s*full odds/i);
  });

  it('DESCRIBES THE SHARED POT THE WAY IT ACTUALLY GROWS', () => {
    render(<SlotsRules />);
    const body = text();
    expect(body, 'the pot starting amount is wrong')
      .toContain(JACKPOT_BASE.toLocaleString());
    expect(body, 'the daily growth is wrong')
      .toContain(JACKPOT_GROWTH_PER_DAY.toLocaleString());
    expect(body, 'the pot cap is wrong').toContain(JACKPOT_CAP.toLocaleString());
  });

  it('SAYS THAT A JACKPOT STOPS AUTO PLAY', () => {
    // The behaviour shipped alongside this; a rules card that does not mention
    // it leaves the player thinking the machine ignored their toggle.
    render(<SlotsRules />);
    expect(text()).toMatch(/auto play switches itself off/i);
  });
});
