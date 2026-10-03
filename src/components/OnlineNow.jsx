/**
 * OnlineNow — the admin view of who is on the site right now, and of every
 * account that has ever been made.
 *
 * "Make it so that an admin is able to see who is all online (even if they
 * aren't friends)." The friends page answers this for the people you chose;
 * the owner needs it for everybody - the cousin with no friend code, the
 * stranger from the post. One row per account seen in the last two minutes,
 * with what they are doing ("Playing Golf", "In Word Hunt lobby", "Shopping")
 * from the same formatter the friends list uses, and a lighter list of who
 * was here in the last hour, so a quiet moment still says whether the evening
 * had anyone in it.
 *
 * Then, on a second tab, "all of the accounts that have been created": every
 * user document, most recently seen first, with a name filter for when the
 * list outgrows a thumb. Read once when the tab is opened, not on mount - the
 * online tab is what the panel is for, and the whole collection is a read per
 * account every time it is fetched.
 *
 * ── IT RE-CUTS ON A CLOCK, NOT ONLY ON A SNAPSHOT ───────────────────────────
 *
 * The heartbeat is a write every fifteen seconds while the app is open. When
 * somebody closes the app the writes simply stop - nothing arrives to say
 * they left - so a list that only changed on snapshots would keep them
 * "online" until some unrelated account's heartbeat happened to land. The
 * split is recomputed every thirty seconds against the clock, which is how
 * a name drops off within the window it should.
 */
import { useEffect, useMemo, useState } from 'react';
import PlayerAvatar from './PlayerAvatar';
import LoadingDots from './LoadingDots';
import { listenRecentlySeen, splitByPresence, fetchAllAccounts, sortBySignup } from '../utils/social/presenceAdmin';
import { shortName, formatUserStatus, formatLastSeen, formatDayLabel } from '../utils/format';
import './CoinTracker.css';
import './OnlineNow.css';

const RECUT_MS = 30_000;

/**
 * The line under a name on the Signups tab.
 *
 * An account with no stamp SAYS SO rather than being left blank or given a
 * made-up date. `joinedAt` is backfilled from Firebase Auth the next time
 * that person opens the app (see joinedAtFor in friends.js), so "not yet
 * known" is a real and temporary state on the day this ships, and reading it
 * as "joined just now" would be the one wrong thing this list could say.
 */
function signupLine(u) {
  if (!u.joinedAt) return 'Signup date not recorded yet';
  return `Joined ${formatDayLabel(u.joinedAt)}`;
}

/** One account, the same on every list; `status` is the line under the name. */
function Row({ u, on, status }) {
  return (
    <li className="on-row">
      <span className={`on-dot${on ? '' : ' off'}`} />
      <PlayerAvatar uid={u.uid} name={u.displayName || 'Player'} frame={u.equipped?.profileFrame} />
      <span className="on-info">
        <span className="on-name">
          {shortName(u.displayName || 'Player')}
          {u.guest && <span className="on-pill">guest</span>}
        </span>
        <span className="on-status">{status}</span>
      </span>
      {typeof u.coins === 'number' && (
        <span className="on-coins">{u.coins.toLocaleString()}</span>
      )}
    </li>
  );
}

export default function OnlineNow() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState('online');       // online | all | signups
  const [all, setAll] = useState(null);           // { accounts, truncated } once fetched
  const [allError, setAllError] = useState(null);
  const [loadingAll, setLoadingAll] = useState(false);
  const [filter, setFilter] = useState('');

  useEffect(() => listenRecentlySeen((list, err) => {
    if (err) { setError(err); return; }
    setError(null);
    setUsers(list);
    setNow(Date.now());
  }), []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), RECUT_MS);
    return () => clearInterval(id);
  }, []);

  const { online, recent } = useMemo(() => splitByPresence(users || [], now), [users, now]);

  const loadAll = async () => {
    setLoadingAll(true);
    setAllError(null);
    try { setAll(await fetchAllAccounts()); } catch (e) { setAllError(e); }
    setLoadingAll(false);
  };
  /**
   * BOTH ACCOUNT TABS SHARE ONE READ. The signup list is the same documents
   * in a different order, and fetching them twice would be a read per account
   * for a sort that can be done here — on a collection the file header
   * already explains is expensive enough to load lazily.
   */
  const openAccounts = (which) => {
    setTab(which);
    if (all === null && !loadingAll) loadAll();
  };

  const shownAccounts = useMemo(() => {
    const list = all?.accounts || [];
    const ordered = tab === 'signups' ? sortBySignup(list) : list;
    const q = filter.trim().toLowerCase();
    return q
      ? ordered.filter(u => (u.displayName || '').toLowerCase().includes(q) || u.uid.toLowerCase().includes(q))
      : ordered;
  }, [all, filter, tab]);

  if (error) {
    return (
      <div className="ct-wrap">
        <h3 className="ct-title">🟢 Online now</h3>
        <p className="el-none">Couldn't read who is online{error.code ? ` (${error.code})` : ''}.</p>
      </div>
    );
  }
  if (users === null) {
    return <div className="ct-wrap"><h3 className="ct-title">🟢 Online now</h3><LoadingDots /></div>;
  }

  return (
    <div className="ct-wrap">
      <h3 className="ct-title">
        🟢 Online now
        {online.length > 0 && <span className="on-count">{online.length}</span>}
      </h3>
      <p className="on-scope">
        Every account, not just friends. Online means a heartbeat in the last two minutes.
      </p>

      <div className="on-tabs" role="tablist" aria-label="Who to show">
        <button type="button" role="tab" aria-selected={tab === 'online'}
          className={`on-tab${tab === 'online' ? ' on' : ''}`} onClick={() => setTab('online')}>
          Online
        </button>
        <button type="button" role="tab" aria-selected={tab === 'all'}
          className={`on-tab${tab === 'all' ? ' on' : ''}`} onClick={() => openAccounts('all')}>
          All accounts{all && <span className="on-tab-n">{all.accounts.length}{all.truncated ? '+' : ''}</span>}
        </button>
        {/* "Who has all signed up, sorted from recent to least recent." The
            same accounts as the tab beside it, ordered by the day they
            joined rather than the last time they were here — which are
            completely different lists once somebody has been playing a while. */}
        <button type="button" role="tab" aria-selected={tab === 'signups'}
          className={`on-tab${tab === 'signups' ? ' on' : ''}`} onClick={() => openAccounts('signups')}>
          Signups
        </button>
      </div>

      {tab === 'online' && (
        <>
          {online.length === 0 ? (
            <p className="el-none">Nobody is on right now.</p>
          ) : (
            <ul className="on-list" aria-label="Online now">
              {online.map(u => <Row key={u.uid} u={u} on status={formatUserStatus(u.lastSeen, u.activeGame)} />)}
            </ul>
          )}
          {recent.length > 0 && (
            <>
              <h4 className="on-sub">Seen in the last hour</h4>
              <ul className="on-list on-list-recent" aria-label="Seen in the last hour">
                {recent.map(u => <Row key={u.uid} u={u} status={formatLastSeen(u.lastSeen)} />)}
              </ul>
            </>
          )}
        </>
      )}

      {(tab === 'all' || tab === 'signups') && (
        <>
          {allError && (
            <p className="el-none">Couldn't read the accounts{allError.code ? ` (${allError.code})` : ''}.</p>
          )}
          {loadingAll && <LoadingDots />}
          {all && (
            <>
              <div className="on-toolbar">
                <input
                  className="on-filter" type="search" value={filter}
                  onChange={e => setFilter(e.target.value)}
                  placeholder="Find a name" aria-label="Find an account by name"
                />
                <button type="button" className="on-refresh" onClick={loadAll} disabled={loadingAll}>Refresh</button>
              </div>
              <p className="on-scope">
                {all.accounts.length.toLocaleString()}{all.truncated ? '+' : ''} account{all.accounts.length === 1 ? '' : 's'},
                {tab === 'signups' ? ' newest signup first.' : ' most recently seen first.'}
                {all.truncated ? ' The list stops at the read limit; the rest are not shown.' : ''}
                {' '}The figure on the right is their coins.
              </p>
              {shownAccounts.length === 0 ? (
                <p className="el-none">{filter ? 'No account matches that.' : 'No accounts yet.'}</p>
              ) : (
                <ul className="on-list" aria-label={tab === 'signups' ? 'Signups' : 'All accounts'}>
                  {shownAccounts.map(u => (
                    <Row key={u.uid} u={u} on={online.some(o => o.uid === u.uid)}
                      status={tab === 'signups' ? signupLine(u)
                        : u.lastSeen ? formatUserStatus(u.lastSeen, u.activeGame) : 'Never opened the app'} />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
