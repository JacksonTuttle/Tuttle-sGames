/**
 * ChallengeAdmin — the whole challenge catalogue, and the two edits an admin
 * can make to it: move one to a different difficulty, or write a new one.
 *
 * Retiering is not cosmetic. A challenge's difficulty decides which box it
 * pays AND which pool it rotates in, so moving "hole an albatross" to Easy
 * makes it an Uncommon-box challenge that turns up among the easy ones — the
 * two always agree because there is only one field.
 *
 * Admin-only, and the rules agree: challengeConfig and challengeBacklog are
 * world-readable (they decide the day, so every client needs them) and
 * admin-writable.
 */
import { useEffect, useState } from 'react';
import {
  BASE_CHALLENGES, CHALLENGE_TIERS, CHALLENGE_TIER_IDS, METRICS, METRIC_IDS,
} from '../utils/daily/challenges';
import {
  fetchChallengeEdits, setChallengeTier, clearChallengeTier,
  addBacklogChallenge, removeBacklogChallenge, resetTodaysChallenges,
} from '../utils/daily/challengeAdmin';
import ConfirmModal from './ConfirmModal';
import './DailyChallenges.css';

const BLANK = { id: '', tier: 'uncommon', metric: 'whRounds', target: 5, text: '' };

export default function ChallengeAdmin() {
  const [edits, setEdits] = useState({ extra: [], retier: {} });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(BLANK);
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState('');

  const reload = () => fetchChallengeEdits().then(setEdits).catch(() => {});
  useEffect(() => { reload(); }, []);

  const all = [...BASE_CHALLENGES.map(c => ({ ...c, source: 'built-in' })),
               ...edits.extra.map(c => ({ ...c, source: 'added' }))];

  const retier = async (id, tier) => {
    setBusy(true); setError('');
    try {
      const original = BASE_CHALLENGES.find(c => c.id === id);
      // Back to where it started means removing the override, not writing one
      // that happens to match — otherwise the map fills with no-ops.
      if (original && original.tier === tier) await clearChallengeTier(id, edits.retier);
      else await setChallengeTier(id, tier);
      await reload();
    } catch (e) { setError(e?.message || 'Could not save'); }
    setBusy(false);
  };

  const add = async () => {
    setBusy(true); setError('');
    try {
      await addBacklogChallenge(draft);
      setDraft(BLANK);
      await reload();
    } catch (e) { setError(e?.message || 'Could not add'); }
    setBusy(false);
  };

  const doReset = async () => {
    setConfirmReset(false);
    setBusy(true); setError(''); setNote('');
    try {
      await resetTodaysChallenges();
      await reload();
      setNote("Everyone has three new challenges. It lasts until midnight.");
    } catch (e) { setError(e?.message || 'Could not reset'); }
    setBusy(false);
  };

  const remove = async (id) => {
    setBusy(true); setError('');
    try { await removeBacklogChallenge(id); await reload(); }
    catch (e) { setError(e?.message || 'Could not remove'); }
    setBusy(false);
  };

  return (
    <div className="ca-wrap">
      <button className="shop-section-toggle" onClick={() => setOpen(o => !o)}>
        <span className="shop-section-label">Admin — Tuttle's Challenges</span>
        <span className="shop-section-count">{all.length}</span>
      </button>

      {open && (
        <>
          {error && <div className="golf-error">{error}</div>}
          {note && <div className="golf-info">{note}</div>}

          <div className="ca-new">
            <h3 className="ca-h">Reset today</h3>
            <button className="shop-sell-btn ca-reset" disabled={busy} onClick={() => setConfirmReset(true)}>
              🔄 New challenges for everyone
            </button>
            <p className="ca-note">
              Draws a fresh three for every player, right now, from the ones
              nobody has seen this week. Nobody's progress is cleared — the
              counters are what people actually did today. Difficulties already
              claimed stay claimed, so this can't be used to hand out boxes.
              Wears off at midnight on its own.
            </p>
          </div>

          <div className="ca-new">
            <h3 className="ca-h">Add a challenge</h3>
            <div className="ca-form">
              <input
                className="ca-in" placeholder="id (e.g. m_wh_12)" value={draft.id}
                onChange={e => setDraft(d => ({ ...d, id: e.target.value }))}
              />
              <select
                className="ca-in" value={draft.tier}
                onChange={e => setDraft(d => ({ ...d, tier: e.target.value }))}
              >
                {CHALLENGE_TIERS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              <select
                className="ca-in" value={draft.metric}
                onChange={e => setDraft(d => ({ ...d, metric: e.target.value }))}
              >
                {METRIC_IDS.map(m => (
                  <option key={m} value={m}>{METRICS[m].label} ({METRICS[m].mode})</option>
                ))}
              </select>
              <input
                className="ca-in" type="number" min="1" value={draft.target}
                onChange={e => setDraft(d => ({ ...d, target: Number(e.target.value) }))}
              />
              <input
                className="ca-in ca-wide" placeholder="What it says on the card" value={draft.text}
                onChange={e => setDraft(d => ({ ...d, text: e.target.value }))}
              />
              <button className="dc-claim" disabled={busy} onClick={add}>Add</button>
            </div>
            <p className="ca-note">
              It joins the rotation straight away, on the difficulty you pick,
              and pays that difficulty's box.
            </p>
          </div>

          <h3 className="ca-h">Every challenge</h3>
          {CHALLENGE_TIERS.map(tier => {
            const mine = all.filter(c => (edits.retier[c.id] || c.tier) === tier.id);
            return (
              <div key={tier.id}>
                <div className="ca-tier-head">
                  <span className={`dc-chip dc-chip-${tier.tone}`}>{tier.label}</span>
                  <span>{mine.length} in rotation · pays a {tier.id} box</span>
                </div>
                {mine.map(c => (
                  <div className="ca-row" key={c.id}>
                    <div className="ca-row-main">
                      <div className="ca-row-text">{c.text}</div>
                      <div className="ca-row-meta">
                        {c.id} · {METRICS[c.metric]?.label || c.metric} ≥ {c.target.toLocaleString()}
                        {c.source === 'added' && <span className="ca-added"> added</span>}
                        {edits.retier[c.id] && <span className="ca-moved"> moved</span>}
                      </div>
                    </div>
                    <select
                      className="ca-in ca-sel" value={tier.id} disabled={busy}
                      onChange={e => retier(c.id, e.target.value)}
                    >
                      {CHALLENGE_TIER_IDS.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                    {c.source === 'added' && (
                      <button aria-label="Close" className="shop-sell-btn" disabled={busy} onClick={() => remove(c.id)}>✕</button>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}

      {confirmReset && (
        <ConfirmModal
          title="New challenges for everyone?"
          message={'Every player gets a different three for the rest of today. '
            + "Progress isn't cleared, and anything already claimed stays claimed."}
          actions={[
            { label: 'Reset today', onClick: doReset },
            { label: 'Cancel', className: 'golf-btn-secondary', onClick: () => setConfirmReset(false) },
          ]}
        />
      )}
    </div>
  );
}
