/**
 * CasinoTracker — the admin view of every bet placed in the casino.
 *
 * Three ways to look at the same lines, because "is anything wrong here?" and
 * "what happened at 9:14?" are different questions:
 *
 *   Feed     — every round, newest first. What actually happened.
 *   Players  — one row each: rounds, wagered, net, biggest swing.
 *   Games    — one row per game, with the house edge it is actually running
 *              at. A game paying out more than it takes shows up here first.
 *
 * And a fourth thing that is not a view of the lines at all: the CHECKS strip,
 * which compares each player's rule-stamped daily ledger against the bets they
 * logged today. The lines themselves are client-reported and prove nothing on
 * their own — see the header of casinoLog.js — but a ledger that moved further
 * than the lines account for is a discrepancy neither side can forge alone,
 * and that is the thing worth an admin's attention.
 *
 * It is deliberately blunt about all of this on screen. An admin tool that
 * looks more certain than it is, is worse than no tool.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  CASINO_GAMES, LEDGER_GAMES, listenCasinoBets, summarize, groupBy, reconcile,
  pruneCasinoBets,
} from '../utils/casinoLog';
import { adminListUsers } from '../utils/coins';
import LoadingDots from './LoadingDots';
import './CasinoTracker.css';

const coins = (n) => `${n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString()}`;
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString()}`;
const pct = (f) => `${(f * 100).toFixed(1)}%`;

const clockOf = (ms) => {
  if (!ms) return '· · ·';
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
};

const gameLabel = (g) => CASINO_GAMES[g] || g;

/**
 * Said next to every result of the ledger check, clean or not.
 *
 * The check compares `gambNet` — the rule-capped gambling ledger — and only
 * three games write it. Every other way coins move in this app (the daily
 * bonus, Word Hunt, Daily Golf, the weekly games, marketplace sales, shop
 * resells, loot boxes, and Blackjack and the Slots jackpot, which settle by
 * their own paths) is invisible to it. So a clean result means "the casino
 * ledger adds up", NOT "nobody is cheating" — and an admin reading the
 * smaller claim as the larger one is the way this screen would do harm.
 * Derived from LEDGER_GAMES so the sentence cannot go stale.
 */
const scopeNote = `Covers ${LEDGER_GAMES.map(gameLabel).join(', ')} only — `
  + 'Blackjack, the Slots jackpot, daily and weekly game winnings, the login '
  + 'bonus and anything sold in the shop or marketplace never touch this '
  + 'ledger, so they can neither cause a gap nor be checked by it.';

/** Net coloured from the PLAYER's side: green means the player is up. The
 *  house edge below is the other way round, and says so. */
const netClass = (n) => (n > 0 ? 'ct-up' : n < 0 ? 'ct-down' : 'ct-flat');

export default function CasinoTracker() {
  const [bets, setBets] = useState(null);
  const [view, setView] = useState('feed');   // feed | players | games
  const [gameFilter, setGameFilter] = useState('');
  const [playerFilter, setPlayerFilter] = useState('');
  const [checks, setChecks] = useState(null);
  const [checking, setChecking] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => listenCasinoBets(setBets), []);

  // Memoised rather than written inline, so a snapshot that changes nothing
  // doesn't hand every useMemo below a new array and rebuild the whole page.
  const all = useMemo(() => bets || [], [bets]);
  const shown = useMemo(() => all.filter(b =>
    (!gameFilter || b.game === gameFilter)
    && (!playerFilter || b.uid === playerFilter)), [all, gameFilter, playerFilter]);

  const totals = useMemo(() => summarize(shown), [shown]);
  const byPlayer = useMemo(() => groupBy(shown, 'uid'), [shown]);
  const byGame = useMemo(() => groupBy(shown, 'game'), [shown]);
  // Which games are actually present, so the filter row doesn't offer four
  // buttons on a table where only Slots has ever been played.
  const gamesSeen = useMemo(() => [...new Set(all.map(b => b.game))], [all]);

  const runChecks = async () => {
    setChecking(true);
    setNote('');
    try {
      // Against ALL loaded lines rather than the filtered ones — a filter is
      // a way of reading the feed, and it must not quietly narrow an
      // integrity check into agreeing with itself.
      setChecks(reconcile(await adminListUsers(200, 'coins'), all));
    } catch (e) {
      setChecks([]);
      setNote(`Couldn't read the players${e?.code ? ` (${e.code})` : ''}.`);
    }
    setChecking(false);
  };

  const runPrune = async () => {
    if (!window.confirm('Delete every logged bet older than 30 days?')) return;
    setPruning(true);
    try {
      const n = await pruneCasinoBets(30);
      setNote(n ? `Removed ${n} old ${n === 1 ? 'line' : 'lines'}.` : 'Nothing old enough to remove.');
    } catch (e) {
      setNote(`Prune failed${e?.code ? ` (${e.code})` : ''}.`);
    }
    setPruning(false);
  };

  if (bets === null) {
    return (
      <div className="settings-section ct">
        <h2 className="settings-section-label">Admin — Casino Tracker</h2>
        <div className="ct-empty">Loading bets<LoadingDots /></div>
      </div>
    );
  }

  return (
    <div className="settings-section ct">
      <h2 className="settings-section-label">Admin — Casino Tracker</h2>
      <span className="settings-toggle-hint">
        Every casino round the games reported, newest first. Payouts are rolled on
        the player's device, so a line is what a client <em>said</em> happened —
        the Checks button is the part nobody can forge from one side.
      </span>

      {/* ── The strip everything else hangs off ─────────────────────────── */}
      <div className="ct-totals">
        <div><b>{totals.rounds.toLocaleString()}</b><span>rounds</span></div>
        <div><b>{coins(totals.wagered)}</b><span>wagered</span></div>
        <div><b className={netClass(totals.net)}>{signed(totals.net)}</b><span>player net</span></div>
        <div><b className={totals.edge >= 0 ? 'ct-up' : 'ct-down'}>{pct(totals.edge)}</b><span>house edge</span></div>
      </div>

      <div className="ct-tabs">
        {[['feed', 'Feed'], ['players', 'Players'], ['games', 'Games']].map(([k, label]) => (
          <button key={k} className={`admin-status-btn ${view === k ? 'ct-on' : ''}`}
            onClick={() => setView(k)}>{label}</button>
        ))}
      </div>

      {(gamesSeen.length > 1 || playerFilter) && (
        <div className="ct-filters">
          <button className={`admin-status-btn ${!gameFilter ? 'ct-on' : ''}`}
            onClick={() => setGameFilter('')}>All games</button>
          {gamesSeen.map(g => (
            <button key={g} className={`admin-status-btn ${gameFilter === g ? 'ct-on' : ''}`}
              onClick={() => setGameFilter(gameFilter === g ? '' : g)}>{gameLabel(g)}</button>
          ))}
          {playerFilter && (
            <button className="admin-status-btn ct-on" onClick={() => setPlayerFilter('')}>
              {byPlayer[0]?.name || 'Player'} ✕
            </button>
          )}
        </div>
      )}

      {shown.length === 0 ? (
        <div className="ct-empty">
          {all.length === 0
            ? 'No bets logged yet. Play a hand and it lands here within a second.'
            : 'Nothing matches that filter.'}
        </div>
      ) : view === 'feed' ? (
        <div className="ct-table">
          <div className="ct-row ct-head">
            <span>Time</span><span>Player</span><span>Game</span>
            <span className="ct-num">Bet</span><span className="ct-num">Result</span>
          </div>
          {shown.map(b => (
            <div key={b.id} className={`ct-row ${b.pending ? 'ct-pending' : ''}`}>
              <span className="ct-time">{clockOf(b.atMs)}</span>
              <span className="ct-name" title={b.uid}>{b.name}</span>
              <span className="ct-game">
                {gameLabel(b.game)}
                {b.detail && <em>{b.detail}</em>}
              </span>
              <span className="ct-num">{coins(b.stake)}</span>
              <span className={`ct-num ${netClass(b.net)}`}>{signed(b.net)}</span>
            </div>
          ))}
          {all.length >= 300 && (
            <div className="ct-empty ct-foot">
              Showing the most recent 300 lines. Older ones are still stored.
            </div>
          )}
        </div>
      ) : view === 'players' ? (
        <div className="ct-table">
          <div className="ct-row ct-head ct-row4">
            <span>Player</span><span className="ct-num">Rounds</span>
            <span className="ct-num">Wagered</span><span className="ct-num">Net</span>
          </div>
          {byPlayer.map(p => (
            <button key={p.key} className="ct-row ct-row4 ct-clickable"
              onClick={() => { setPlayerFilter(p.key); setView('feed'); }}>
              <span className="ct-name">
                {p.name}
                <em>{p.wins}W · {p.losses}L{p.pushes ? ` · ${p.pushes}P` : ''}</em>
              </span>
              <span className="ct-num">{p.rounds.toLocaleString()}</span>
              <span className="ct-num">{coins(p.wagered)}</span>
              <span className={`ct-num ${netClass(p.net)}`}>{signed(p.net)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="ct-table">
          <div className="ct-row ct-head ct-row4">
            <span>Game</span><span className="ct-num">Rounds</span>
            <span className="ct-num">Wagered</span><span className="ct-num">Edge</span>
          </div>
          {byGame.map(g => (
            <div key={g.key} className="ct-row ct-row4">
              <span className="ct-name">
                {gameLabel(g.key)}
                <em>biggest win {coins(g.biggestWin)} · worst {coins(g.biggestLoss)}</em>
              </span>
              <span className="ct-num">{g.rounds.toLocaleString()}</span>
              <span className="ct-num">{coins(g.wagered)}</span>
              <span className={`ct-num ${g.edge >= 0 ? 'ct-up' : 'ct-down'}`}>{pct(g.edge)}</span>
            </div>
          ))}
          <div className="ct-empty ct-foot">
            Edge is the house's share of everything wagered. Negative means that
            game is paying out more than it takes.
          </div>
        </div>
      )}

      {/* ── The one check that isn't self-reported ───────────────────────── */}
      <div className="ct-checks">
        <div className="ct-tabs">
          <button className="admin-status-btn" disabled={checking} onClick={runChecks}>
            {checking ? 'Checking…' : 'Check against the ledger'}
          </button>
          <button className="admin-status-btn" disabled={pruning} onClick={runPrune}>
            {pruning ? 'Pruning…' : 'Prune 30d+'}
          </button>
        </div>
        {note && <span className="settings-toggle-hint">{note}</span>}
        {checks !== null && (checks.length === 0 ? (
          <span className="settings-toggle-hint">
            Every player&apos;s gambling ledger matches the bets they logged today. ✓{' '}
            <b>{scopeNote}</b>
          </span>
        ) : (
          <>
            <span className="settings-toggle-hint">
              These players&apos; <b>gambling ledger</b> moved further today than their
              logged bets explain. A gap can just be a dropped line — the log is
              best-effort — but a large one is the shape of coins arriving without a
              round behind them. {scopeNote}
            </span>
            {checks.map(c => (
              <div key={c.uid} className="ct-row ct-row4">
                <span className="ct-name">{c.name}</span>
                <span className="ct-num">{signed(c.ledger)}</span>
                <span className="ct-num">{signed(c.logged)}</span>
                <span className="ct-num ct-down">{signed(c.gap)}</span>
              </div>
            ))}
            <div className="ct-empty ct-foot">ledger · logged · gap</div>
          </>
        ))}
      </div>
    </div>
  );
}
