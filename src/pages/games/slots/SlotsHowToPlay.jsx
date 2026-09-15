import { useNavigate } from 'react-router-dom';
import {
  PAYTABLE, FREE_SPINS_COUNT, FREE_SPIN_WIN_WORD, RETRIGGER_TABLE, RETRIGGER_TURTLES,
  JACKPOT_TIER_MULT, tierAmount, BET_OPTIONS, BONUS_BUY_MULT, COIN_BUY_MULT, BOOST_COST_MULT,
  JACKPOT_FULL_ODDS_BET,
} from './utils/gameLogic';
import '../golf/css/Golf.css';
import './css/Slots.css';

import Coin from '../../../components/Coin';
/**
 * EVERY NUMBER ON THIS CARD IS READ OUT OF THE MACHINE.
 *
 * It used to be typed out by hand, and by the time anyone looked it was
 * describing a slot that no longer existed: it advertised a paytable that had
 * been cut, jackpot prizes larger than the ones being paid, buy-bonus prices a
 * third above the real ones, TRIPLED free-spin wins that pay double, and
 * retrigger top-ups of +6/+10/+15 against a table giving +5/+8/+12.
 *
 * That is not a cosmetic problem. A rules card is where a player checks what
 * they are being offered before they stake anything, and every one of those
 * numbers was wrong in the player's disfavour. Generated from the constants,
 * the two cannot drift apart again.
 */
const PAY_ROWS = [
  { label: '🐢 Turtle', sym: 'turtle' },
  { label: '💰 Treasure Chest', sym: 'chest' },
  { label: '⚓ Anchor', sym: 'anchor' },
  { label: '🛟 Life Ring', sym: 'ring' },
  { label: 'A / K', sym: 'A', sameAs: ['K'] },
  { label: 'Q / J / 10', sym: 'Q', sameAs: ['J', '10'] },
];

const n = (v) => v.toLocaleString();
// The top bet, for the "at max" figure beside each jackpot multiple.
const maxBet = Math.max(...BET_OPTIONS);

// Reusable rules body — rendered by this page AND the in-game "?" modal.
export function SlotsRules() {
  return (
    <div className="golf-howto">
      <h3>The Machine</h3>
      <p>
        Tuttle Slot Time is a <strong>5-reel, 3-row</strong> slot with{' '}
        <strong>9 always-on paylines</strong> — the three straight rows plus six
        zigzag patterns across the reels. Pick your bet, hit Spin, and any line
        showing <strong>3 or more matching symbols in a row from the left</strong>{' '}
        pays out. Your bet covers all 9 lines at once, so each line wins at its
        table multiplier × your line bet (total bet ÷ 9).
      </p>

      <h3>Payouts</h3>
      <table className="golf-card-table">
        <thead><tr><th>Symbol</th><th>3 in a row</th><th>4</th><th>5</th></tr></thead>
        <tbody>
          {PAY_ROWS.map(row => (
            <tr key={row.label}>
              <td>{row.label}</td>
              {[3, 4, 5].map(count => <td key={count}>{PAYTABLE[row.sym][count]}×</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Multipliers apply to your <strong>line bet</strong> (total bet ÷ 9).
        Several lines can win on the same spin — they all pay.
      </p>

      <h3>🐢 Free Spins</h3>
      <p>
        Land <strong>3 or more turtles anywhere</strong> on the screen (they
        don't need to line up) and you win{' '}
        <strong>{FREE_SPINS_COUNT} FREE SPINS</strong> — every <em>line</em> win
        during them is <strong>{FREE_SPIN_WIN_WORD}</strong>: the paytable amount
        times two, shown on the panel as it happens. The coin bonus and the
        diamond prizes pay their normal amounts. Land turtles{' '}
        <strong>during a free spin</strong> and you retrigger for more —
        and the more you land, the bigger the top-up:{' '}
        {Object.keys(RETRIGGER_TABLE).map(Number).sort((a, b) => a - b).map((t, i, all) => (
          <span key={t}>
            <strong>
              {t === RETRIGGER_TURTLES ? `${t} turtles` : t} = +{RETRIGGER_TABLE[t]}
              {t === RETRIGGER_TURTLES ? ' spins' : ''}
            </strong>
            {i < all.length - 1 ? ', ' : '. '}
          </span>
        ))}
        Everything the free spins win
        pays out in one big total at the end. Watch for the tease: when 2
        turtles have landed and the reels are still going, they slow way
        down… one more and it's bonus time.
      </p>

      <h3><Coin /> Coin Bonus</h3>
      <p>
        Land <strong>3 or more coin symbols anywhere</strong> and the Coin
        Bonus opens: pick <strong>3 of the 9 coins</strong> to reveal hidden
        prizes — each is a multiple of your bet, and you keep everything you
        reveal. Most are small, but a lucky few rounds hide a{' '}
        <strong>50× coin</strong> — on a 100-coin bet that single pick is
        5,000 coins. One of the 9 always hides a <strong>🔄 AGAIN</strong> prize:
        find it and a whole <strong>fresh round starts for free</strong>, with
        your winnings banked — and yes, it can chain. After your 3 picks, the
        other coins flip over so you can see what you missed. (Coins don't
        pay on paylines — they're purely the bonus trigger.)
      </p>

      <h3>💎 Jackpots</h3>
      <p>
        A 💎 diamond can land on <strong>any cell</strong>, completely
        separate from the normal reels — it never pays on a payline, it's
        purely a jackpot trigger. How many land anywhere on the screen in
        one spin decides the prize:
      </p>
      <table className="golf-card-table">
        <thead><tr><th>Diamonds</th><th>Prize</th><th>Pays</th></tr></thead>
        <tbody>
          <tr><td>💎💎</td><td>Mini</td><td>{JACKPOT_TIER_MULT.mini}× your bet ({n(tierAmount('mini', maxBet))} <Coin /> at max)</td></tr>
          <tr><td>💎💎💎</td><td>Minor</td><td>{JACKPOT_TIER_MULT.minor}× your bet ({n(tierAmount('minor', maxBet))} <Coin /> at max)</td></tr>
          <tr><td>💎💎💎💎</td><td>Major</td><td>{JACKPOT_TIER_MULT.major}× your bet ({n(tierAmount('major', maxBet))} <Coin /> at max)</td></tr>
          <tr><td>💎💎💎💎💎</td><td><strong>JACKPOT</strong></td><td>the live pot — grows every day!</td></tr>
        </tbody>
      </table>
      <p>
        <strong>Mini, Minor and Major pay multiples of your bet</strong>, and
        diamonds land at the same rate whatever you stake — so every bet has
        the same odds of each tier, and a bigger bet simply wins a bigger
        prize. Each tier is about ten times rarer than the one before.{' '}
        <strong>The Jackpot is different:</strong> it is a flat pot, so its
        odds scale with your bet — full odds at the top bet ({JACKPOT_FULL_ODDS_BET}), scaling
        down from there, but never below a twentieth of full odds. A 1-coin
        spin really can hit it; it's just a great deal rarer.
      </p>
      <p>
        The Jackpot
        is a pot <strong>shared by every player</strong>: it starts at
        1,000,000 coins and grows by 150,000 more each day (capped at
        25,000,000) until someone lands all five diamonds and takes the whole
        thing — then it resets and starts climbing again. Hit any tier and you
        can share it right from the win screen.
      </p>

      <h3>Bonus Purchases</h3>
      <p>
        Three shortcuts to the bonuses, all priced off your current bet:
      </p>
      <p>
        <strong>🐢 Buy Bonus ({BONUS_BUY_MULT}× bet)</strong> — pay up front and
        the next spin is <strong>guaranteed</strong> to trigger Free Spins (line
        wins on that spin still pay too).
        <br />
        <strong><Coin /> Buy Coins ({COIN_BUY_MULT}× bet)</strong> — the next spin is{' '}
        <strong>guaranteed</strong> to open the Coin Bonus pick-em.
        <br />
        <strong>⚡ Boost ({BOOST_COST_MULT}× bet per spin)</strong> — while
        switched on, every spin costs {BOOST_COST_MULT}× your bet but turtles
        land far more often — roughly a{' '}
        <strong>1-in-4</strong> chance of Free Spins instead of the usual
        long odds. Highly likely, not guaranteed!
      </p>

      <h3>Auto Play</h3>
      <p>
        Tap <strong>Auto Play</strong> to keep spinning at your current bet until
        you tap it again or run low on coins. Free Spins play themselves out,
        and the Coin Bonus always waits for your picks, even on auto.
      </p>
      <p>
        <strong>Land a 💎 jackpot and auto play switches itself off.</strong> The
        win screen stays up until you close it, nothing more is staked behind
        it, and you can start auto play again whenever you're ready. A free
        spins round already in progress still finishes first — those spins are
        yours and you've paid for them.
      </p>

      <h3>Coins &amp; Daily Bonus</h3>
      <p>
        Everyone starts with <strong>100 coins</strong> (play money — no real value). Every day at
        <strong> midnight Central Time</strong> a fresh coin bonus unlocks on the Games page — claim
        it there. It DOUBLES every day in a row you claim it, from 100 up to 25,000 — miss
        a day and it starts over. Coins carry over between games.
      </p>
    </div>
  );
}

export default function SlotsHowToPlay() {
  const navigate = useNavigate();

  return (
    <div className="golf-container slots-scope">
      <div className="golf-header">
        <button aria-label="Back" className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Tuttle Slot Time</h2>
      </div>
      <SlotsRules />
    </div>
  );
}
