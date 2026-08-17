import { useNavigate } from 'react-router-dom';
import '../golf/css/Golf.css';
import './css/Slots.css';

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
          <tr><td>🐢 Turtle</td><td>50×</td><td>150×</td><td>500×</td></tr>
          <tr><td>💰 Treasure Chest</td><td>30×</td><td>100×</td><td>250×</td></tr>
          <tr><td>⚓ Anchor</td><td>25×</td><td>80×</td><td>200×</td></tr>
          <tr><td>🛟 Life Ring</td><td>20×</td><td>60×</td><td>150×</td></tr>
          <tr><td>A / K</td><td>15×</td><td>40×</td><td>100×</td></tr>
          <tr><td>Q / J / 10</td><td>10×</td><td>30×</td><td>75×</td></tr>
        </tbody>
      </table>
      <p>
        Multipliers apply to your <strong>line bet</strong> (total bet ÷ 9).
        Several lines can win on the same spin — they all pay.
      </p>

      <h3>🐢 Free Spins</h3>
      <p>
        Land <strong>3 or more turtles anywhere</strong> on the screen (they
        don't need to line up) and you win <strong>10 FREE SPINS</strong> —
        every win during them is <strong>TRIPLED</strong>. Land turtles{' '}
        <strong>during a free spin</strong> and you retrigger for more —
        and the more you land, the bigger the top-up:{' '}
        <strong>2 turtles = +2 spins</strong>, <strong>3 = +6</strong>,{' '}
        <strong>4 = +10</strong>, <strong>5 = +15</strong>. Everything the free spins win
        pays out in one big total at the end. Watch for the tease: when 2
        turtles have landed and the reels are still going, they slow way
        down… one more and it's bonus time.
      </p>

      <h3>🪙 Coin Bonus</h3>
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
          <tr><td>💎💎</td><td>Mini or Minor</td><td>2,000 / 5,000 🪙</td></tr>
          <tr><td>💎💎💎</td><td>Major</td><td>20,000 🪙</td></tr>
          <tr><td>💎💎💎💎</td><td>Major</td><td>20,000 🪙</td></tr>
          <tr><td>💎💎💎💎💎</td><td><strong>JACKPOT</strong></td><td>the live pot — grows every day!</td></tr>
        </tbody>
      </table>
      <p>
        <strong>The more you bet, the better your diamond odds.</strong>{' '}
        Jackpot prizes are flat coin amounts rather than multiples of your
        bet, so diamonds land in proportion to your stake — full odds at the
        top bet (500), scaling down from there — but never below a twentieth of
        full odds, however little you stake. So a 1-coin spin really can hit
        one; it's just a great deal rarer.
      </p>
      <p>
        Two diamonds always wins Mini <em>or</em> Minor — Minor is the rarer of
        the two. All four tiers get rarer as the prize gets bigger. The Jackpot
        is a pot <strong>shared by every player</strong>: it starts at
        1,000,000 coins and grows by 250,000 more each day (capped at
        25,000,000) until someone lands all five diamonds and takes the whole
        thing — then it resets and starts climbing again. Hit any tier and you
        can share it right from the win screen.
      </p>

      <h3>Bonus Purchases</h3>
      <p>
        Three shortcuts to the bonuses, all priced off your current bet:
      </p>
      <p>
        <strong>🐢 Buy Bonus (24× bet)</strong> — pay up front and the next spin
        is <strong>guaranteed</strong> to trigger Free Spins (line wins on
        that spin still pay too).
        <br />
        <strong>🪙 Buy Coins (26× bet)</strong> — the next spin is{' '}
        <strong>guaranteed</strong> to open the Coin Bonus pick-em.
        <br />
        <strong>⚡ Boost (6× bet per spin)</strong> — while switched on, every
        spin costs 6× your bet but turtles land far more often — roughly a{' '}
        <strong>1-in-4</strong> chance of Free Spins instead of the usual
        long odds. Highly likely, not guaranteed!
      </p>

      <h3>Auto Play</h3>
      <p>
        Tap <strong>Auto Play</strong> to keep spinning at your current bet until
        you tap it again or run low on coins. Free Spins play themselves out,
        and the Coin Bonus always waits for your picks, even on auto.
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
        <button className="golf-back-btn" onClick={() => navigate('/home')}>&#8592;</button>
        <h2>How to Play Tuttle Slot Time</h2>
      </div>
      <SlotsRules />
    </div>
  );
}
