/** The rules card for Tiger Claws, shown behind the ? on the game screen. */
import {
  TRACKS, MAX_RANK, BASE_DAILY, MAX_DAILY, IDLE_SHARE, IDLE_CAP_HOURS,
} from '../../../utils/tiger';

const n = (x) => Math.round(x).toLocaleString();

export default function TigerRules() {
  return (
    <div className="golf-rules">
      <h3>The idea</h3>
      <p>
        Your tiger hunts, endlessly. He swings on his own whether the app is open or
        not, and every creature he puts down pays coins.
      </p>

      <h3>Tap him</h3>
      <p>
        <strong>Tap the creature to hit it yourself.</strong> Your taps land alongside
        his swings, so a creature that takes six seconds on its own goes down in about
        one and a half while you are playing.
      </p>
      <p>
        That is the whole point of the game: he earns while you are away, and he earns
        about two and a half times faster while you are here.
      </p>

      <h3>The day's hunting</h3>
      <p>
        There is a <strong>limit to what he can earn in a day</strong> — {n(BASE_DAILY)} to
        start with, up to {n(MAX_DAILY)} fully upgraded. Left completely alone he earns
        about {Math.round(IDLE_SHARE * 100)}% of it over a full day; playing gets you the
        rest, and gets it sooner.
      </p>
      <p>
        Coins bank themselves as you fight, so there is nothing to remember. Time away
        stops piling up after <strong>{IDLE_CAP_HOURS} hours</strong> — a night loses
        nothing, a week away is still only half a day's worth.
      </p>

      <h3>Upgrades</h3>
      <table className="golf-card-table">
        <thead><tr><th>Track</th><th>What it does</th></tr></thead>
        <tbody>
          {TRACKS.map(t => (
            <tr key={t.id}><td>{t.icon} {t.name}</td><td>{t.desc}</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        Each runs to rank {MAX_RANK}. They are not interchangeable: <strong>Power</strong> only
        pays while you are watching, <strong>Speed</strong> only pays while you are not,
        and <strong>Fury</strong> improves whichever you were already doing.
      </p>

      <h3>The creatures</h3>
      <p>
        They get tougher exactly as fast as he does, so a kill always takes about the
        same time. What grows is what a kill <em>pays</em>.
      </p>
    </div>
  );
}
