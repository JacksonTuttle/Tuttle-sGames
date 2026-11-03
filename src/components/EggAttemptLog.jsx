/**
 * EggAttemptLog — who has been hunting the easter egg, and how close they got.
 *
 * ── WHAT WAS ASKED FOR ──────────────────────────────────────────────────────
 *
 * "Can we also keep a log of the people that have tried to get close to the
 * Easter egg and what the farthest step they have gotten is? Only for admin to
 * see."
 *
 * One row a player: the farthest step, how many times they have reached one,
 * and when the last one was. ADMIN ONLY in two independent places, which is
 * the point — the Settings section is behind isAdminEmail, and so is the LIST
 * rule on `eggAttempts`. The second one is the control; the first is only
 * tidiness, because a check the app performs is advice.
 *
 * It is `list` and not `read` because those are different permissions and the
 * difference was a shipped bug: with the whole of `read` admin-only, the
 * player's own client could not fetch its own row, which it does before
 * writing one, so nobody but the admin was ever logged and this panel showed
 * exactly one hunter. Enumerating the collection is the log and stays shut;
 * fetching the row about yourself is not.
 *
 * ── IT IS A SIBLING OF EggRunReadout, NOT A REPLACEMENT ─────────────────────
 *
 * That one says where the run on THIS DEVICE has got to, live, which is the
 * tool for "why did it not work for me". This says who in the family has been
 * trying at all, which is the question that had no answer before — the egg's
 * only trace used to be the payout on the eighteenth tap.
 *
 * ── LOADED ON A BUTTON ──────────────────────────────────────────────────────
 *
 * Not on mount. Settings is a screen an admin opens for every other reason in
 * the app, and this is a whole-collection read plus a profile read per row. It
 * is also the same shape as the Players list above it, which an admin already
 * knows to press.
 *
 * NOTHING HERE IS A MEASUREMENT. `best` is whatever a phone wrote, nobody
 * refereed the taps, and the panel says so on screen rather than looking more
 * certain than it is. It is safe precisely because no payout reads it — see
 * src/utils/eggAttemptLog.js.
 */
import { useState } from 'react';
import {
  listEggAttempts, readEggCrown, EGG_ATTEMPT_CAP, EGG_STEP_LABEL,
} from '../utils/eggAttemptAudit';
import LoadingDots from './LoadingDots';

const when = (ms) => {
  if (!ms) return 'unknown';
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export default function EggAttemptLog() {
  const [state, setState] = useState(null);   // null | 'loading' | result | 'failed'
  /** Who holds the first-finder crown, once it has been read. */
  const [crown, setCrown] = useState(null);

  const load = async () => {
    setState('loading');
    // The crown is garnish and the list is the panel, so they are separate
    // awaits and only the list can fail the load.
    readEggCrown().then(setCrown).catch(() => {});
    try {
      setState(await listEggAttempts());
    } catch (e) {
      console.error('Easter egg attempt log failed to load:', e);
      setState('failed');
    }
  };

  const result = state && state !== 'loading' && state !== 'failed' ? state : null;

  return (
    <div className="settings-section">
      <h2 className="settings-section-label">Admin — Easter egg hunters</h2>
      <span className="settings-toggle-hint">
        Everybody who has got at least one step into the easter egg, farthest
        first. A row appears on the fifth tap of the dealer-voice button, so
        nobody lands here by brushing past it. Nobody but an admin can read
        this.
      </span>

      {crown && (
        <span className="settings-toggle-hint" style={{ color: '#8fd6a0', fontWeight: 700 }}>
          {crown.name} found it first{crown.at ? ` on ${when(crown.at)}` : ''} — the
          twenty-five billion is gone and everybody after them gets the small one.
        </span>
      )}

      {state === null && (
        <button className="admin-status-btn" onClick={load}>Load Hunters</button>
      )}
      {state === 'loading' && <LoadingDots />}
      {state === 'failed' && (
        <span className="settings-toggle-hint">
          Could not read it. If this account is not the admin the rules refuse
          the read, which is the same thing a network failure looks like here.
        </span>
      )}

      {result && result.rows.length === 0 && (
        <span className="settings-toggle-hint">
          Nobody has got a step in yet.
        </span>
      )}

      {result && result.rows.map((r) => (
        <div
          key={r.uid}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
            padding: '6px 8px', borderRadius: 8, background: 'rgba(255,255,255,0.04)',
          }}
        >
          <span style={{
            flex: 1, minWidth: 90, fontSize: '0.85rem', fontWeight: 600,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {r.name || r.uid.slice(0, 8)}
          </span>
          <span style={{
            fontSize: '0.8rem', fontWeight: 700,
            // Green only for the one that finished. The two middle steps are
            // near misses and reading them as a win is the mistake this
            // panel could invite.
            color: r.best >= 3 ? '#8fd6a0' : 'var(--gold-bright, #f0cf8c)',
          }}>
            {EGG_STEP_LABEL[r.best] || `Step ${r.best}`}
          </span>
          <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>
            {r.tries} {r.tries === 1 ? 'run' : 'runs'} · {when(r.at)}
          </span>
        </div>
      ))}

      {result && result.rows.length > 0 && (
        <span className="settings-toggle-hint">
          &ldquo;Runs&rdquo; counts how many times they reached a step, not how
          many taps. The step is what their phone reported — nothing refereed
          the taps, and nothing is paid on this, which is why it is allowed to
          be the phone&rsquo;s word.
          {result.capped && ` Showing the first ${EGG_ATTEMPT_CAP} of ${result.total}.`}
        </span>
      )}

      {result && (
        <button className="admin-status-btn" onClick={load}>Refresh</button>
      )}
    </div>
  );
}
