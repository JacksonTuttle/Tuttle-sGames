/**
 * LoginDayRepair — put the right number back on a count that ran away.
 *
 * ── WHY THIS EXISTS AT ALL ──────────────────────────────────────────────────
 *
 * `users/{uid}` carries `allow update: if isAdminEmail()`, an unconditional
 * bypass taken before any validator runs. The login ladder's 20-hour cooldown
 * was therefore the one rule the OWNER never had, so seven app opens in an
 * afternoon really were seven days on their account and really did pay a Mythic
 * box — while every other player sat behind the cooldown the whole time, which
 * is why exactly one account is wrong.
 *
 * The credit path is fixed: the calendar day is pinned before anything else
 * runs, with a device latch in front of it. That stops the count climbing. It
 * does not un-count the days that were already banked, and nothing else in the
 * app can write `lifeDays` to a chosen value — so without this the wrong number
 * is simply permanent.
 *
 * ── IT ONLY GOES DOWN, AND THAT IS THE WHOLE SAFETY ARGUMENT ────────────────
 *
 * A box is coins. `lifeDays` minus a ladder's watermark is what decides how many
 * are owed, so a field that could be typed upwards would be a coin faucet with a
 * text box in front of it: one stray zero on 22 banks 200 days and hands over
 * twenty-eight Mythic boxes. correctLoginDays refuses anything that is not
 * strictly lower, this refuses to submit it, and the two together mean a typo is
 * a no-op rather than a payout.
 *
 * The watermarks are deliberately untouched. Boxes already opened stay opened —
 * see correctLoginDays for why moving them would re-open them.
 */
import { useState } from 'react';
import { auth } from '../firebase';
import { isAdmin } from '../utils/social/admin';
import { correctLoginDays } from '../utils/economy/loginBoxStore';
import './LoginDayRepair.css';

export default function LoginDayRepair({ uid, current, onDone }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  // Belt as well as braces. The rules are the control — a non-admin's write of
  // `lifeDays` fails the validator — but the panel this sits in is admin-only
  // and there is no reason for the field to exist for anybody else.
  if (!isAdmin(auth.currentUser)) return null;

  const now = Math.max(0, Math.floor(Number(current) || 0));
  const next = Math.floor(Number(value));
  const valid = value !== '' && Number.isFinite(next) && next >= 0 && next < now;

  const submit = async () => {
    setBusy(true);
    try {
      const ok = await correctLoginDays(uid, next, now);
      setNote(ok ? `lifeDays is now ${next}` : 'refused — it can only go down');
      if (ok) onDone?.();
    } catch (e) {
      // Shown rather than swallowed. A silent failure here reads exactly like a
      // successful write that did not stick, which is the confusion this whole
      // feature exists to end.
      setNote(`failed: ${e?.code || e?.message || 'unknown'}`);
    }
    setBusy(false);
  };

  return (
    <div className="dc-repair">
      <label htmlFor="dc-repair-days">
        lifetime login days — currently {now}. Correct it DOWN to the true count;
        boxes already opened stay opened.
      </label>
      <div className="dc-repair-row">
        <input
          id="dc-repair-days"
          type="number"
          inputMode="numeric"
          min="0"
          max={Math.max(0, now - 1)}
          value={value}
          placeholder={String(now)}
          onChange={e => { setValue(e.target.value); setNote(null); }}
        />
        <button type="button" disabled={!valid || busy} onClick={submit}>
          {busy ? '…' : 'Correct'}
        </button>
      </div>
      {note && <span className="dc-repair-note">{note}</span>}
    </div>
  );
}
