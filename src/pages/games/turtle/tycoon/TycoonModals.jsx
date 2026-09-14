/**
 * TycoonModals — the two things that interrupt.
 *
 * A reward just earned, and news of a battle that happened while you were
 * away. Together because they are the same shape — a thing that happened, on
 * top of everything, with one way out.
 */
import Turtle from '../../../../components/Turtle';
import { num as n } from '../../../../utils/format';
import { tierById, gearTier } from '../../../../utils/turtle/turtle';
import { useEffect, useRef } from 'react';
import { tabLabel } from './labels';

import Coin from '../../../../components/Coin';
/** What he brought home. */
export function RewardModal({ reward, turtle, onClose }) {
  const battle = reward.battle;
  const lostFight = !!battle && !battle.attackerWon;
  const good = reward.escape ? reward.freed : !lostFight;
  const total = reward.coins + (battle?.attackerWon ? battle.amount : 0);
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  return (
    <div className="tt-modal-wrap" onClick={onClose}>
      <div className="tt-modal" onClick={e => e.stopPropagation()}>
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={good ? 'happy' : 'sad'} size={150} gear={gearTier(turtle).id} />
        <div className={`tt-modal-title ${good ? 'good' : 'bad'}`}>
          {reward.escape
            ? (reward.freed ? 'Rescued!' : 'They kept him')
            : lostFight ? 'Robbed on the road!'
            : `${reward.tier.name} complete!`}
        </div>
        <div className="tt-modal-coins">+{n(total)} <Coin /></div>
        {battle && (
          <div className={`tt-battle ${battle.attackerWon ? 'won' : 'lost'}`}>
            <div className="tt-battle-line">
              <b>{turtle.name}</b>
              <span className="tt-vs">vs</span>
              <b>{battle.defenderTurtle}</b>
            </div>
            <div className="tt-modal-sub">
              {battle.attackerWon
                ? <>He saw them off and took <b>{n(battle.amount)} coins</b> from their satchel.</>
                : <>They were stronger. The whole {reward.tier.name} haul —{' '}
                    <b>{n(battle.amount)} coins</b> — went with them.</>}
            </div>
            <div className="tt-battle-odds">
              {Math.round(battle.chance * 100)}% in your favour · Shell and Speed decide a fight
            </div>
          </div>
        )}
        {reward.chest && (
          <div className="tt-chest">
            <div className="tt-chest-top">🧰 A chest on the road</div>
            <div className="tt-chest-name">{reward.chest.name}</div>
            <div className="tt-modal-sub">
              {reward.chest.slot === 'artifact'
                ? <>{reward.chest.blurb} Coins cannot buy this one — it is yours for good,
                    in the <b>{tabLabel('finds')}</b> tab.</>
                : <>A rare {reward.chest.kind === 'color' ? 'shell' : 'pattern'} — coins
                    cannot buy this one. It is in the <b>{tabLabel('finds')}</b> tab, and
                    you put it on him in the <b>{tabLabel('look')}</b> tab.</>}
            </div>
          </div>
        )}
        {reward.road && (
          <div className="tt-chest">
            <div className="tt-chest-top">🗺️ A road he did not know</div>
            <div className="tt-chest-name">
              {tierById(reward.road)?.icon} {tierById(reward.road)?.name}
            </div>
            <div className="tt-modal-sub">
              {tierById(reward.road)?.desc} It is on the quest board from now on —
              one more offer to choose from, every time he comes home.
            </div>
          </div>
        )}
        {reward.escape && !reward.freed && (
          <div className="tt-modal-sub">
            The whole haul is gone, but he is home and unharmed. A better Shell means
            fewer captures, and a wider gap to aim at when one happens.
          </div>
        )}
        <button ref={closeRef} className="tt-btn tt-primary" onClick={onClose}>
          {lostFight ? 'Next time' : 'Nice work'}
        </button>
      </div>
    </div>
  );
}

/**
 * FIGHTS SOMEBODY ELSE STARTED, already settled by the time this shows.
 *
 * The coins have moved before this appears — the effect above pays or docks
 * and closes each battle, and this reports what it did. That order matters:
 * a modal the player could dismiss before the write landed would be a modal
 * they could dismiss to avoid paying.
 */
export function BattleNews({ news, turtle, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  const net = news.reduce((s, b) => s + b.delta, 0);
  return (
    <div className="tt-modal-wrap" onClick={onClose}>
      <div className="tt-modal" onClick={e => e.stopPropagation()}>
        <Turtle color={turtle.color} pattern={turtle.pattern}
          mood={net >= 0 ? 'happy' : 'sad'} size={130} gear={gearTier(turtle).id} />
        <div className={`tt-modal-title ${net >= 0 ? 'good' : 'bad'}`}>
          {news.length === 1 ? 'While you were away' : `${news.length} fights while you were away`}
        </div>
        <div className="tt-news">
          {news.map(b => (
            <div key={b.id} className={`tt-news-row ${b.delta >= 0 ? 'won' : 'lost'}`}>
              <span>
                {b.delta >= 0
                  ? <><b>{b.defenderTurtle}</b> saw off <b>{b.attackerTurtle}</b></>
                  : <><b>{b.attackerTurtle}</b> robbed <b>{b.defenderTurtle}</b></>}
              </span>
              <b className="tt-news-coins">{b.delta >= 0 ? '+' : ''}{n(b.delta)}</b>
            </div>
          ))}
        </div>
        <div className="tt-modal-sub">
          Only what a turtle is <i>carrying</i> is ever at stake — never your balance. Bring
          him home sooner and there is less on him to take.
        </div>
        <button ref={closeRef} className="tt-btn tt-primary" onClick={onClose}>Right</button>
      </div>
    </div>
  );
}
