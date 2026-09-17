/**
 * OnlineNow — the admin view of who is on the site right now.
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
import { listenRecentlySeen, splitByPresence } from '../utils/social/presenceAdmin';
import { shortName, formatUserStatus, formatLastSeen } from '../utils/format';
import './CoinTracker.css';
import './OnlineNow.css';

const RECUT_MS = 30_000;

export default function OnlineNow() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(() => Date.now());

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
      {online.length === 0 ? (
        <p className="el-none">Nobody is on right now.</p>
      ) : (
        <ul className="on-list" aria-label="Online now">
          {online.map(u => (
            <li key={u.uid} className="on-row">
              <span className="on-dot" />
              <PlayerAvatar uid={u.uid} name={u.displayName || 'Player'} frame={u.equipped?.profileFrame} />
              <span className="on-info">
                <span className="on-name">
                  {shortName(u.displayName || 'Player')}
                  {u.guest && <span className="on-pill">guest</span>}
                </span>
                <span className="on-status">{formatUserStatus(u.lastSeen, u.activeGame)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {recent.length > 0 && (
        <>
          <h4 className="on-sub">Seen in the last hour</h4>
          <ul className="on-list on-list-recent" aria-label="Seen in the last hour">
            {recent.map(u => (
              <li key={u.uid} className="on-row">
                <span className="on-dot off" />
                <PlayerAvatar uid={u.uid} name={u.displayName || 'Player'} frame={u.equipped?.profileFrame} />
                <span className="on-info">
                  <span className="on-name">
                    {shortName(u.displayName || 'Player')}
                    {u.guest && <span className="on-pill">guest</span>}
                  </span>
                  <span className="on-status">{formatLastSeen(u.lastSeen)}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
