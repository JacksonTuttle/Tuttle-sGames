/**
 * RevealStage — the card in the middle of the reveal: a shared word, one
 * player's unique words, or the winner.
 *
 * Lifted out of WordHuntFriendsGame, which sits on its line ceiling, when the
 * winner card stopped taking its verdict from the step and started taking it
 * from the round's full standings. Keeping the three cards together is also
 * the only way to see that they are one thing with three faces — the screen
 * shows exactly one of them at a time.
 */
import LoadingDots from '../../../../components/LoadingDots';
import PlayerAvatar from '../../../../components/PlayerAvatar';

/**
 * @param {object} p
 * @param {boolean} p.tallying  entries are still arriving; no step to show yet
 * @param {object} p.step       the step this phone has reached, or undefined
 * @param {{uids: string[], score: number}} p.winners  from roundWinners(table)
 * @param {Function} p.nameOf   uid -> display name
 */
export default function RevealStage({ tallying, step, winners, nameOf }) {
  /**
   * THE WINNER COMES FROM THE TABLE, NOT FROM THE STEP. The step's own `tied`
   * is built from the entries the reveal was named with, and a phone whose
   * round ended after the host stopped waiting is not among them — which is
   * how a host who lost by 500 points was announced as the winner above a
   * final table that said otherwise. See roundWinners.
   *
   * The step is still the fallback, for a room whose standings this phone has
   * not got yet: an empty table would otherwise blank the card rather than
   * show the old, wrong answer or nothing at all.
   */
  const tied = winners?.uids?.length ? winners.uids : (step?.tied || []);
  const score = winners?.uids?.length ? winners.score : (step?.score ?? 0);

  return (
    <div className="wh-reveal-stage">
      {tallying && (
        <div className="wh-reveal-label"><LoadingDots label="Tallying up the words" /></div>
      )}
      {step?.kind === 'shared' && (
        <>
          {/* "Everyone found" only when everyone actually did. With three in
              a room and two finders it used to say it anyway, which is false
              on the most-read card of the round — and the two faces under it
              were the giveaway. See buildReveal. */}
          <div className="wh-reveal-label">
            {step.everyone
              ? 'Everyone found'
              : `${step.finders.length} of you found`}
          </div>
          <div className="wh-reveal-word">{step.word}</div>
          <div className="wh-reveal-finders">
            {step.finders.map(uid => (
              <div key={uid} className="wh-friends-player">
                <PlayerAvatar uid={uid} name={nameOf(uid)} />
                <span className="wh-friends-name">{nameOf(uid)}</span>
              </div>
            ))}
          </div>
          <div className="wh-reveal-points">+{step.points} each</div>
        </>
      )}
      {step?.kind === 'player' && (
        <>
          <div className="wh-reveal-label">Only {nameOf(step.uid)} found</div>
          {step.words.length ? (
            <div className="wh-reveal-list">
              {step.words.map(w => (
                <span key={w.word} className="wh-found-chip big">{w.word} +{w.points}</span>
              ))}
            </div>
          ) : (
            <div className="wh-reveal-word small">nothing nobody else had</div>
          )}
        </>
      )}
      {step?.kind === 'winner' && (
        <>
          <div className="wh-reveal-label">{tied.length > 1 ? 'It is a tie' : 'Winner'}</div>
          <div className="wh-reveal-word">{tied.map(nameOf).join(' & ')}</div>
          <div className="wh-reveal-points">{score} points</div>
        </>
      )}
    </div>
  );
}
