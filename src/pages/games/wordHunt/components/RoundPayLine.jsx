/**
 * RoundPayLine — what THIS phone's friends round paid, under the reveal.
 *
 * The same two lines the solo results screen shows, because a room that pays
 * and does not say so looks exactly like one that does not pay. Rendered by
 * WordHuntFriendsGame only once the reveal is over: a coin line above
 * "Everyone found" would give away that the round is settled before the
 * words are. Lifted out of the screen when it crossed the file-size ceiling;
 * the class names are the ones wordHuntFriendsCoins.test looks for.
 *
 * `roundPay` is { paid, status, worth }: what awardFunRoundCoins returned plus
 * what the round was worth before the daily allowance trimmed it, which is
 * the figure a guest is told an account would have been paid.
 */
import Coin from '../../../../components/Coin';
import { isGuest } from '../../../../utils/social/guest';
import { FUN_DAILY_COIN_CAP, POINTS_PER_COIN } from '../utils/gameLogic';

function sentence(roundPay) {
  if (isGuest()) {
    return roundPay.worth > 0
      ? `Guests don’t earn coins — an account would have been paid ${roundPay.worth.toLocaleString()} for this round.`
      : `Guests don’t earn coins — with an account, ${POINTS_PER_COIN} points earns 1 coin on every friends round.`;
  }
  if (roundPay.status === 'refused') {
    return 'Couldn’t bank those coins — you’ll need a few seconds between rounds. Your score still counts.';
  }
  if (roundPay.status === 'capped') {
    return `That’s today’s ${FUN_DAILY_COIN_CAP.toLocaleString()}-coin fun limit — friends rounds and Play for Fun share it. Today’s board still pays in full.`;
  }
  return `${POINTS_PER_COIN} points earns 1 coin, up to ${FUN_DAILY_COIN_CAP.toLocaleString()} a day across friends rounds and Play for Fun.`;
}

export default function RoundPayLine({ roundPay }) {
  if (!roundPay) return null;
  const refused = roundPay.status === 'refused';
  return (
    <div className="wh-friends-pay">
      {roundPay.paid > 0 && (
        <p className="dg-saved" style={{ color: '#fde047', fontWeight: 700 }}>
          <Coin /> +{roundPay.paid.toLocaleString()} coins
        </p>
      )}
      <p className={refused ? 'dg-save-error' : 'dg-saved'} style={refused ? undefined : { opacity: 0.6 }}>
        {sentence(roundPay)}
      </p>
    </div>
  );
}
