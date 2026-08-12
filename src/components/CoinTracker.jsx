/**
 * CoinTracker — the admin view of every coin that moves, and where it goes.
 *
 * This was a casino tracker. It answered "how is Slots doing?" and nothing
 * else, which is the smaller half of the question — a balance that looks wrong
 * is usually wrong somewhere other than the tables. It now covers every faucet
 * and sink in the app.
 *
 * Four ways to read the same lines, because "is anything wrong here?", "where
 * is the money going?" and "what happened at 9:14?" are different questions:
 *
 *   Money    — created, destroyed, and the net MINTED. The economy in one row,
 *              with transfers held out so a busy market day doesn't read as
 *              inflation.
 *   Sources  — one row per faucet/sink: in, out, net, and the house edge for
 *              anything that was actually staked.
 *   Players  — one row each: earned, spent, net.
 *   Feed     — every line, newest first. What actually happened.
 *
 * And the CHECKS strip, which is the only thing on the page that is not simply
 * what a client reported — see reconcile() in coinLog.js, and read what it
 * does NOT cover before treating a clean result as an all-clear.
 *
 * It is deliberately blunt about that on screen. An admin tool that looks more
 * certain than it is, is worse than no tool.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  COIN_SOURCES, LEDGER_SOURCES, listenCoinLog, summarize, groupBy, moneyFlow,
  reconcile, pruneCoinLog, sourceLabel,
} from '../utils/coinLog';
import { adminListUsers } from '../utils/coins';
import LoadingDots from './LoadingDots';
import './CoinTracker.css';

const coins = (n) => `${n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString()}`;
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n)).toLocaleString()}`;
const pct = (f) => (f === null ? '—' : `${(f * 100).toFixed(1)}%`);

const clockOf = (ms) => {
  if (!ms) return '· · ·';
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
};

/** Coloured from the PLAYER's side: green means coins arriving. The house-edge
 *  column reuses these and says so in its own caption, since there the sign
 *  means the opposite thing. */
const netClass = (n) => (n > 0 ? 'ct-up' : n < 0 ? 'ct-down' : 'ct-flat');

const FLOW_LABEL = {
  faucet: 'Created', sink: 'Destroyed', wager: 'Staked', transfer: 'Transferred',
  unknown: 'Unclassified',
};

/**
 * Said next to every result of the ledger check, clean or not.
 *
 * The check compares `gambNet` — the rule-capped gambling ledger — and only
 * three sources write it. Everything else on this page moves coins by another
 * path and is invisible to it. So a clean result means "the casino ledger adds
 * up", NOT "nobody is cheating", and an admin reading the smaller claim as the
 * larger one is the way this screen would do harm. Derived from LEDGER_SOURCES
 * so the sentence cannot go stale.
 */
const scopeNote = `Covers ${LEDGER_SOURCES.map(sourceLabel).join(', ')} only — every other `
  + 'row on this page (golf, Word Hunt, bonuses, placements, loot boxes, the shop, '
  + 'the marketplace, Blackjack and the jackpot) moves coins by a path this check '
  + 'cannot see, so none of them can cause a gap or be checked by it.';

export default function CoinTracker() {
  const [lines, setLines] = useState(null);
  const [view, setView] = useState('money');   // money | sources | players | feed
  const [sourceFilter, setSourceFilter] = useState('');
  const [playerFilter, setPlayerFilter] = useState('');
  const [checks, setChecks] = useState(null);
  const [checking, setChecking] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => listenCoinLog(setLines), []);

  // Memoised rather than written inline, so a snapshot that changes nothing
  // doesn't hand every useMemo below a new array and rebuild the whole page.
  const all = useMemo(() => lines || [], [lines]);
  const shown = useMemo(() => all.filter(l =>
    (!sourceFilter || l.source === sourceFilter)
    && (!playerFilter || l.uid === playerFilter)), [all, sourceFilter, playerFilter]);

  const totals = useMemo(() => summarize(shown), [shown]);
  const flow = useMemo(() => moneyFlow(shown), [shown]);
  const bySource = useMemo(() => groupBy(shown, 'source'), [shown]);
  const byPlayer = useMemo(() => groupBy(shown, 'uid'), [shown]);
  const sourcesSeen = useMemo(() => [...new Set(all.map(l => l.source))], [all]);

  const runChecks = async () => {
    setChecking(true);
    setNote('');
    try {
      // Against ALL loaded lines rather than the filtered ones — a filter is a
      // way of reading the feed, and it must not quietly narrow an integrity
      // check into agreeing with itself.
      setChecks(reconcile(await adminListUsers(200, 'coins'), all));
    } catch (e) {
      setChecks([]);
      setNote(`Couldn't read the players${e?.code ? ` (${e.code})` : ''}.`);
    }
    setChecking(false);
  };

  const runPrune = async () => {
    if (!window.confirm('Delete every logged line older than 30 days?')) return;
    setPruning(true);
    try {
      const n = await pruneCoinLog(30);
      setNote(n ? `Removed ${n} old ${n === 1 ? 'line' : 'lines'}.` : 'Nothing old enough to remove.');
    } catch (e) {
      setNote(`Prune failed${e?.code ? ` (${e.code})` : ''}.`);
    }
    setPruning(false);
  };

  if (lines === null) {
    return (
      <div className="settings-section ct">
        <h2 className="settings-section-label">Admin — Coin Tracker</h2>
        <div className="ct-empty">Loading the ledger<LoadingDots /></div>
      </div>
    );
  }

  return (
    <div className="settings-section ct">
      <h2 className="settings-section-label">Admin — Coin Tracker</h2>
      <span className="settings-toggle-hint">
        Every coin that moves — bonuses, golf, Word Hunt, placements, the shop, loot
        boxes, the marketplace and the casino. Payouts are rolled on the player&apos;s
        device, so a line is what a client <em>said</em> happened; the Checks button is
        the part nobody can forge from one side.
      </span>

      <div className="ct-totals">
        <div><b>{totals.count.toLocaleString()}</b><span>lines</span></div>
        <div><b className="ct-up">{coins(totals.earned)}</b><span>in</span></div>
        <div><b className="ct-down">{coins(totals.spent)}</b><span>out</span></div>
        <div><b className={netClass(flow.minted)}>{signed(flow.minted)}</b><span>minted</span></div>
      </div>

      <div className="ct-tabs">
        {[['money', 'Money'], ['sources', 'Sources'], ['players', 'Players'], ['feed', 'Feed']].map(([k, label]) => (
          <button key={k} className={`admin-status-btn ${view === k ? 'ct-on' : ''}`}
            onClick={() => setView(k)}>{label}</button>
        ))}
      </div>

      {(sourceFilter || playerFilter) && (
        <div className="ct-filters">
          <button className="admin-status-btn ct-on"
            onClick={() => { setSourceFilter(''); setPlayerFilter(''); }}>
            Clear filter ✕
          </button>
        </div>
      )}

      {shown.length === 0 ? (
        <div className="ct-empty">
          {all.length === 0
            ? 'Nothing logged yet. Claim a bonus or play a hole and it lands here within a second.'
            : 'Nothing matches that filter.'}
        </div>
      ) : view === 'money' ? (
        /* ── WHERE THE MONEY COMES FROM AND GOES ─────────────────────────── */
        <div className="ct-table">
          <div className="ct-money">
            <div className="ct-money-row">
              <span>Created out of nothing</span>
              <b className="ct-up">{coins(flow.created)}</b>
            </div>
            <div className="ct-money-row">
              <span>Destroyed</span>
              <b className="ct-down">{coins(flow.destroyed)}</b>
            </div>
            <div className="ct-money-row ct-money-total">
              <span>Net minted</span>
              <b className={netClass(flow.minted)}>{signed(flow.minted)}</b>
            </div>
            <div className="ct-money-row">
              <span>Moved between players</span>
              <b className="ct-flat">{coins(flow.transferred)}</b>
            </div>
          </div>
          <div className="ct-empty ct-foot">
            Minted is what the economy actually gained: coins created minus coins
            destroyed. Player-to-player transfers are held out — a marketplace sale is
            one player&apos;s gain and another&apos;s identical loss, so counting it
            would show a busy trading day as inflation while not one coin was made.
            Items aren&apos;t coins, so a loot box reads as a pure sink.
          </div>
          <div className="ct-row ct-head ct-row3"><span>Flow</span><span className="ct-num">Net</span><span className="ct-num">Share</span></div>
          {['faucet', 'sink', 'wager', 'transfer', 'unknown'].filter(f => flow.byFlow[f] !== undefined).map(f => (
            <div key={f} className="ct-row ct-row3">
              <span className="ct-name">{FLOW_LABEL[f]}</span>
              <span className={`ct-num ${netClass(flow.byFlow[f])}`}>{signed(flow.byFlow[f])}</span>
              <span className="ct-num ct-flat">
                {totals.earned + totals.spent > 0
                  ? pct(Math.abs(flow.byFlow[f]) / (totals.earned + totals.spent)) : '—'}
              </span>
            </div>
          ))}
        </div>
      ) : view === 'sources' ? (
        /* ── ONE ROW PER FAUCET AND SINK ─────────────────────────────────── */
        <div className="ct-table">
          <div className="ct-row ct-head ct-row4">
            <span>Source</span><span className="ct-num">In</span>
            <span className="ct-num">Out</span><span className="ct-num">Net</span>
          </div>
          {bySource.map(s => (
            <button key={s.key} className="ct-row ct-row4 ct-clickable"
              onClick={() => { setSourceFilter(s.key); setView('feed'); }}>
              <span className="ct-name">
                {sourceLabel(s.key)}
                <em>
                  {FLOW_LABEL[s.flow]} · {s.count.toLocaleString()} lines
                  {s.edge !== null && ` · ${pct(s.edge)} edge`}
                </em>
              </span>
              <span className="ct-num ct-up">{s.earned ? coins(s.earned) : '—'}</span>
              <span className="ct-num ct-down">{s.spent ? coins(s.spent) : '—'}</span>
              <span className={`ct-num ${netClass(s.net)}`}>{signed(s.net)}</span>
            </button>
          ))}
          <div className="ct-empty ct-foot">
            Edge is the house&apos;s share of everything staked, shown only where
            something was staked. Negative means that game is paying out more than it
            takes.
          </div>
        </div>
      ) : view === 'players' ? (
        <div className="ct-table">
          <div className="ct-row ct-head ct-row4">
            <span>Player</span><span className="ct-num">In</span>
            <span className="ct-num">Out</span><span className="ct-num">Net</span>
          </div>
          {byPlayer.map(p => (
            <button key={p.key} className="ct-row ct-row4 ct-clickable"
              onClick={() => { setPlayerFilter(p.key); setView('feed'); }}>
              <span className="ct-name">
                {p.name}
                <em>{p.count.toLocaleString()} lines</em>
              </span>
              <span className="ct-num ct-up">{p.earned ? coins(p.earned) : '—'}</span>
              <span className="ct-num ct-down">{p.spent ? coins(p.spent) : '—'}</span>
              <span className={`ct-num ${netClass(p.net)}`}>{signed(p.net)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="ct-table">
          <div className="ct-row ct-head">
            <span>Time</span><span>Player</span><span>Source</span>
            <span className="ct-num">Stake</span><span className="ct-num">Change</span>
          </div>
          {shown.map(l => (
            <div key={l.id} className={`ct-row ${l.pending ? 'ct-pending' : ''}`}>
              <span className="ct-time">{clockOf(l.atMs)}</span>
              <span className="ct-name" title={l.uid}>{l.name}</span>
              <span className="ct-game">
                {sourceLabel(l.source)}
                {l.detail && <em>{l.detail}</em>}
              </span>
              <span className="ct-num">{l.stake ? coins(l.stake) : '—'}</span>
              <span className={`ct-num ${netClass(l.amount)}`}>{signed(l.amount)}</span>
            </div>
          ))}
          {all.length >= 400 && (
            <div className="ct-empty ct-foot">
              Showing the most recent 400 lines. Older ones are still stored.
            </div>
          )}
        </div>
      )}

      {(sourcesSeen.length > 1 && view === 'feed') && (
        <div className="ct-filters">
          <button className={`admin-status-btn ${!sourceFilter ? 'ct-on' : ''}`}
            onClick={() => setSourceFilter('')}>All</button>
          {sourcesSeen.map(s => (
            <button key={s} className={`admin-status-btn ${sourceFilter === s ? 'ct-on' : ''}`}
              onClick={() => setSourceFilter(sourceFilter === s ? '' : s)}>{sourceLabel(s)}</button>
          ))}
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
        <span className="settings-toggle-hint">
          {Object.keys(COIN_SOURCES).length} sources tracked. Every coin write in the
          app logs here, and a test fails if a new one is added without one.
        </span>
      </div>
    </div>
  );
}
