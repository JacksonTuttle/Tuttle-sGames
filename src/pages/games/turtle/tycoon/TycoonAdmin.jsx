/**
 * TycoonAdmin — the admin test panel.
 *
 * Seeded quests, gear grants and the rest of the levers used to put the game
 * into a state worth looking at. Its own file because it has a different
 * reason to change from every other line in the tycoon screen: it moves when
 * TESTING needs something, not when the game does.
 */
import { ADMIN_ACTIONS, ADMIN_GROUPS, QUEST_SEED_ACTIONS } from '../../../../utils/turtle/turtleAdmin';
import TrialSandbox from './TrialSandbox';
import { GEAR_ADMIN_ACTIONS } from '../../../../utils/economy/gearAdmin';
import { useState } from 'react';

/**
 * THE ADMIN TEST PANEL — every state in the game, one tap away.
 *
 * This game is built out of real hours, which is its whole appeal and also the
 * reason its most interesting screens are the least looked at: a capture needs
 * a finished quest and an unlucky roll, a milestone needs a million coins
 * brought home, a battle needs two turtles on the road at once. The parts most
 * likely to be broken are exactly the parts nobody can reach.
 *
 * Collapsed by default and last on the screen, because it is scaffolding and
 * should never be the thing an admin's eye lands on first. See
 * utils/turtleAdmin.js for what each button writes and what the access costs.
 */
export function AdminPanel({ uid, turtle, say }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);

  const run = async (action) => {
    setBusy(action.id);
    try { await action.run(uid, turtle); say(action.label); }
    catch (e) { say(e?.message || 'Refused'); }
    setBusy(null);
  };

  return (
    <div className="tt-panel tt-admin">
      <button className="tt-admin-head" onClick={() => setOpen(o => !o)}>
        🔧 Test panel <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <div className="tt-note">
            Writes turtle states directly. No coins move — payouts still go the
            ordinary way, through the ordinary limits. The Kit row is the one
            exception: bought cosmetics live in the inventory on your user
            document, so those two write there instead.
            {' '}<b>Finish a road</b> drops a completed quest of that tier, ready
            to claim — including the grand roads, which are otherwise days of
            waiting. Claiming a SECOND grand haul on the same day is refused by
            the server, and that is correct rather than broken: the cooldown is
            the only thing bounding the biggest payout in the game.
          </div>
          {[...ADMIN_GROUPS, ...new Set(GEAR_ADMIN_ACTIONS.map(a => a.group))].map(group => (
            <div key={group} className="tt-admin-group">
              <div className="tt-admin-label">{group}</div>
              <div className="tt-admin-row">
                {[...ADMIN_ACTIONS, ...QUEST_SEED_ACTIONS, ...GEAR_ADMIN_ACTIONS]
                  .filter(a => a.group === group).map(a => (
                  <button key={a.id} className="tt-admin-btn" disabled={busy === a.id}
                    onClick={() => run(a)}>
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {/* LAST, and it writes nothing at all - unlike every button above
              it. The escape trials are the least reachable code in the game
              (a capture, then three drawn from the road's band) and the most
              likely to need tuning, so they get a way in that does not
              involve waiting thirty-six hours for a grand road. See
              TrialSandbox. */}
          <TrialSandbox />
        </>
      )}
    </div>
  );
}
