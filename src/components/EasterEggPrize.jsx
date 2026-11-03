/**
 * EasterEggPrize — what somebody sees the moment they find the easter egg.
 *
 * ── WHY IT LIVES ON THE SHOP SCREEN ─────────────────────────────────────────
 *
 * The sequence ends on `shop:sections` (see src/utils/easterEgg.js), so the
 * Shop is where the player is standing when it completes, every time. Mounting
 * this there rather than in App keeps the whole feature — this component, the
 * callable, and `firebase/functions` behind it — out of the entry chunk that
 * every phone downloads to look at the home screen. easterEgg.test.js asserts
 * the last token is a `shop:` one so that stays true.
 *
 * ── THE CLAIM IS MADE HERE, NOT WHERE THE TAP WAS COUNTED ───────────────────
 *
 * The tap counter is pure and knows nothing about Firebase. This hears that
 * the sequence finished, asks the server, and says what the server decided —
 * which is the only thing worth showing, because the server is what actually
 * owns the once-ever bound.
 *
 * Three answers, three sentences:
 *
 *   paid      the ten billion is on the account
 *   already   this account found it before. NOT an error: the taps still work
 *             afterwards, and somebody showing a friend how to do it runs the
 *             whole sequence again.
 *   guest     guests hold no balance to pay into.
 */
import { useEffect, useState } from 'react';
import { subscribeEgg } from '../utils/easterEgg';
import { startEggAttemptLog } from '../utils/eggAttemptLog';
import { logClientError } from '../utils/errorLog';
import Coin from './Coin';
import './EasterEggPrize.css';

export default function EasterEggPrize() {
  // null = nothing to show. Otherwise 'claiming' | 'paid' | 'already' |
  // 'guest' | 'failed'.
  const [state, setState] = useState(null);
  /**
   * What the server actually decided: { amount, youAreFirst, firstName }.
   *
   * Held rather than recomputed, because the CLIENT CANNOT WORK IT OUT. Which
   * tier a claim lands in depends on a document only the Cloud Function reads,
   * and this modal used to print the client's EGG_PRIZE constant as though it
   * were the payout — which was true while there was one tier and would now be
   * a screen telling somebody they had won twenty-five billion while 25,000
   * landed in their balance.
   */
  const [answer, setAnswer] = useState(null);

  useEffect(() => subscribeEgg(() => { setAnswer(null); setState('claiming'); }), []);

  // The admin-only attempt log. Idempotent, and EggStepToast on Roulette and
  // Friends starts it too — whichever screen the player reaches first wins.
  // Here as well as there because the log records the FINISH, which happens on
  // this screen, and a log that only started when a toast had been rendered
  // would be one reorder of EGG_SEQUENCE away from missing it.
  useEffect(() => { startEggAttemptLog(); }, []);

  useEffect(() => {
    if (state !== 'claiming') return undefined;
    let live = true;
    (async () => {
      try {
        // Imported here rather than at the top of the file so the Firebase
        // functions client is fetched when somebody actually finds the egg,
        // which for any one account happens at most once ever.
        const { claimEasterEgg } = await import('../utils/easterEggClaim');
        const out = await claimEasterEgg();
        if (!live) return;
        setAnswer(out || null);
        setState(out?.paid ? 'paid' : (out?.reason || 'failed'));
      } catch (e) {
        if (!live) return;
        // WORTH A LINE IN THE LOG. Somebody did eighteen taps in a minute and
        // the server did not answer; the prize is still claimable (nothing was
        // written) but they have no way to know that, and this is the only
        // trace there would be.
        logClientError({ error: e, where: 'easter-egg' });
        setState('failed');
      }
    })();
    return () => { live = false; };
  }, [state]);

  if (!state) return null;

  const close = () => { setState(null); setAnswer(null); };
  /** Whoever holds the crown, if anybody does and it is not this player. */
  const beatenBy = !answer?.youAreFirst && answer?.firstName ? answer.firstName : '';
  const title = state === 'paid' ? 'Easter egg found!'
    : state === 'already' ? 'You already found this one'
    : state === 'guest' ? 'Easter egg found!'
    : state === 'claiming' ? 'Easter egg found!'
    : 'Easter egg found!';

  return (
    <div className="egg-overlay" role="dialog" aria-modal="true" aria-label="Easter egg" onClick={close}>
      <div className="egg-card" onClick={(e) => e.stopPropagation()}>
        <div className="egg-mark" aria-hidden="true">🥚</div>
        <h2 className="egg-title">{title}</h2>

        {state === 'claiming' && <p className="egg-sub">Counting it out…</p>}

        {state === 'paid' && (
          <>
            {/* The SERVER'S number, not the constant. See `answer` above. */}
            <div className="egg-prize">
              <Coin /> {(answer?.amount ?? 0).toLocaleString()}
            </div>
            {answer?.youAreFirst && (
              <p className="egg-first">You found it first.</p>
            )}
            {beatenBy && (
              <p className="egg-first egg-first-other">
                {beatenBy} found it first!
              </p>
            )}
            <p className="egg-sub">
              {answer?.youAreFirst
                ? 'Eighteen taps, three screens, under a minute, and nobody had '
                  + 'done it before you. Nobody ever will again.'
                : beatenBy
                  ? 'The big one goes to whoever gets there first, and it has '
                    + 'gone. This is what is left of it — still yours, once.'
                  : 'Eighteen taps, three screens, under a minute. It pays once '
                    + '— and that is the last one of these you will find.'}
            </p>
          </>
        )}

        {state === 'already' && (
          <>
            <p className="egg-sub">
              You did the whole sequence again, which is fair enough — but it
              only lands once per account.
            </p>
            {beatenBy && (
              <p className="egg-first egg-first-other">
                {beatenBy} found it first!
              </p>
            )}
          </>
        )}

        {state === 'guest' && (
          <p className="egg-sub">
            Guests don&rsquo;t hold a balance, so there&rsquo;s nowhere to put
            it. Make an account and do it again.
          </p>
        )}

        {state === 'failed' && (
          <p className="egg-sub">
            Found it — but the coins couldn&rsquo;t be fetched just now. Nothing
            was used up; try the sequence again in a minute.
          </p>
        )}

        <button className="egg-btn" onClick={close}>
          {state === 'paid' ? 'Spend it' : 'Close'}
        </button>
      </div>
    </div>
  );
}
