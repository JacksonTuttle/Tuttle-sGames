/**
 * UpdateBanner — "there is a newer version, tap to get it".
 *
 * The visible half of the stale-build problem described in utils/appVersion.
 * Deliberately a prompt rather than an automatic reload: this app is nothing
 * but games, and reloading somebody mid-hand to fix a cosmetic bug is a worse
 * bug than the one being fixed.
 *
 * "Later" hides it for this session only. It does not remember, because the
 * whole failure mode here is a phone quietly staying on an old build — a
 * dismissal that outlived the session would recreate exactly that.
 */
import { useState } from 'react';
import { useAppUpdate } from '../hooks/useAppUpdate';
import { applyUpdate } from '../utils/appVersion';
import './UpdateBanner.css';

export default function UpdateBanner() {
  const ready = useAppUpdate();
  const [hidden, setHidden] = useState(false);

  if (!ready || hidden) return null;

  return (
    <div className="upd-banner" role="status">
      <div className="upd-text">
        <b>A new version is ready.</b>
        <span className="upd-sub">Version {ready} — reload to get it.</span>
      </div>
      <button className="upd-later" onClick={() => setHidden(true)}>Later</button>
      <button className="upd-go" onClick={() => applyUpdate(ready)}>Update</button>
    </div>
  );
}
