/**
 * TycoonPanels — the four panels that hang off the tycoon screen.
 *
 * Artifacts, the daily wheel, prestige and the milestone ladder. Each is a
 * self-contained feature with its own rules module behind it, and each is one
 * a reader goes looking for by name — which is the whole argument for them
 * being findable by name rather than at line 1,048 of something else.
 */
import SpinWheel from '../SpinWheel';
import { ARTIFACTS, foundArtifacts, hasArtifact, artifactBlockedReason, msUntilReady } from '../../../../utils/turtle/turtleArtifacts';
import { MILESTONES, RARE_COSMETICS, nextMilestone, milestonesPassed, tokensAvailable, foundCosmetics, lifetimeOf } from '../../../../utils/turtle/turtleRewards';
import { TRACKS, MAX_RANK, ranks, canPrestige, prestigeBlockedReason, prestigeLevel, prestigeMult, nextPrestige, upcomingPrestigeBonus } from '../../../../utils/turtle/turtle';
import { num as n } from '../../../../utils/format';
import { spinBlockedReason, msUntilSpin, SPIN_PRIZES } from '../../../../utils/turtle/turtleSpin';
import { ProgressBar } from './TycoonChrome';
import { human, tabLabel } from './labels';

/**
 * WHAT HE HAS FOUND, and what it does.
 *
 * Every artifact is SHOWN whether it has been found or not, greyed until it
 * turns up. A list that only fills in is a list nobody knows the length of —
 * and half the pull of a chest is knowing what is still out there.
 *
 * RARE LOOKS ARE LISTED HERE TOO, and that is a fix rather than a flourish.
 * A chest holds one of two things, and only one of them used to leave a trace
 * anywhere a player would go looking: an artifact landed on this tab under the
 * word FINDS, while a shell colour landed as one more tappable swatch in a grid
 * of swatches, unnamed. A player who opened a chest, was told they had found
 * "Ember", and came to the only screen in the game that counts found things saw
 * 0 / 5 — and reported, reasonably, that the chest had been empty.
 *
 * So both halves of a chest are counted on the tab called Finds. Wearing one is
 * still the Look tab's job; knowing you HAVE one is this tab's.
 */
export function Artifacts({ turtle, now, busy, onUse }) {
  const found = foundArtifacts(turtle);
  const looks = foundCosmetics(turtle);
  return (
    <div className="tt-arti">
      <div className="tt-panel">
        <div className="tt-row">
          <span className="tt-label">🧰 Finds</span>
          <span className="tt-value">{found.length} <em>/ {ARTIFACTS.length}</em></span>
        </div>
        <div className="tt-note">
          Chests on the road hold these. Coins cannot buy them, and they are never
          used up — each just needs a rest afterwards.
        </div>
      </div>

      {/* The other half of a chest. Named, not just coloured — a swatch that
          quietly became tappable is not a receipt for anything. */}
      <div className="tt-panel">
        <div className="tt-row">
          <span className="tt-label">🎨 Rare looks</span>
          <span className="tt-value">{looks.length} <em>/ {RARE_COSMETICS.length}</em></span>
        </div>
        <div className="tt-note">
          Chests hold these too — shells and patterns coins cannot buy. Put a found
          one on him in the {tabLabel('look')} tab.
        </div>
        <div className="tt-finds-looks">
          {RARE_COSMETICS.map(c => {
            const have = looks.includes(c.id);
            return (
              <span key={c.id} className={`tt-find-look${have ? '' : ' locked'}`}>
                {c.shell && <i className="tt-find-dot" style={{ background: c.shell }} />}
                {have ? c.name : `🔒 ${c.name}`}
              </span>
            );
          })}
        </div>
      </div>

      {ARTIFACTS.map(a => {
        const have = hasArtifact(turtle, a.id);
        const why = artifactBlockedReason(turtle, a.id, now);
        const resting = msUntilReady(turtle, a.id, now);
        const armed = !!turtle?.charms?.[a.id];
        return (
          <div key={a.id} className={`tt-panel tt-arti-card ${have ? '' : 'locked'}`}>
            <div className="tt-row">
              <span className="tt-label">{have ? a.icon : '🔒'} {a.name}</span>
              {armed && <span className="tt-arti-armed">Hung on his next quest</span>}
            </div>
            <div className="tt-note">{have ? a.blurb : 'Not found yet — keep opening chests.'}</div>
            {have && <div className="tt-note tt-arti-note">{a.note}</div>}
            {have && (
              <button className={`tt-btn ${why ? '' : 'tt-primary'}`}
                disabled={busy || !!why || armed}
                onClick={() => onUse(a)}>
                {armed ? 'Ready to go'
                  : resting > 0 ? `Resting — ${human(resting)}`
                  : why || 'Use it'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * THE DAILY WHEEL.
 *
 * On screen when the wheel can actually be turned, and silent otherwise — the
 * caller decides, see spinPanelVisible. It used to be there on every day
 * including the ones it could not be used, on the argument that a greyed button
 * with no explanation is the most annoying thing a daily reward can do. The
 * trouble is that the wheel is a large piece of art on a phone screen, and in
 * every blocked state it was kept for, the spin could not be spent on that
 * quest whatever the player did next. It was reported as exactly that: it takes
 * up a lot of room and cannot be used. turtleSpin.js has the case-by-case.
 *
 * The result stays up after the wheel stops rather than flashing past, because
 * the thing it changed is a timer three panels away that the player was not
 * looking at.
 */
export function DailyWheel({ turtle, now, busy, spin, spinning, onSpin, onSettled }) {
  const blocked = spinBlockedReason(turtle, now);
  const waiting = msUntilSpin(turtle, now);
  return (
    <div className="tt-panel tt-spin">
      <div className="tt-row">
        <span className="tt-label">🎡 Daily spin</span>
        {waiting > 0 && !spinning && (
          <span className="tt-value tt-spin-when">{human(waiting)}</span>
        )}
      </div>
      <SpinWheel result={spin} spinning={spinning} onSettled={onSettled} />
      {spin && !spinning ? (
        <div className="tt-spin-won">
          {/* THE PRIZE, AND THEN WHAT IT WAS WORTH HERE. A wheel that announces
              six hours and takes two is not wrong — two is all there was — but
              a player who reads the first number and then looks at the clock
              has been told something that did not happen.

              A MINUTE OF SLACK, because the two numbers are measured a moment
              apart: the prize is chosen, then the write computes what is left
              from the clock as it is by then. Without it, a two-hour prize on a
              trip with two hours to run reports itself as clamped over three
              seconds of drift — a caveat about nothing, on the common case. */}
          <b>{spin.hours} hour{spin.hours === 1 ? '' : 's'}</b>
          {typeof spin.took === 'number' && spin.took < spin.hours * 3600000 - 60000
            ? <> — more than the trip had left. The last <b>{human(spin.took)}</b> came
              off and he is home.</>
            : <> off his trip.</>}
        </div>
      ) : (
        <div className="tt-note">
          {spinning
            ? 'Spinning…'
            : blocked || `Up to ${Math.max(...SPIN_PRIZES.map(p => p.hours))} hours off his trip.`}
        </div>
      )}
      <button className={`tt-btn tt-spin-btn ${blocked || spinning ? '' : 'tt-primary'}`}
        disabled={busy || spinning || !!blocked} onClick={onSpin}>
        {spinning ? 'Spinning…' : waiting > 0 ? 'Spun today' : 'Spin'}
      </button>
    </div>
  );
}

/**
 * PRESTIGE — the only thing left once there is nothing left.
 *
 * Shown from the start rather than appearing at the end, and greyed until he
 * is ready. A reward nobody knows exists is not a reward: the whole reason
 * this was built is that a maxed turtle had nowhere to go, and a player who
 * cannot see where the road ends has the same problem one rank earlier.
 */
export function Prestige({ turtle, busy, onAsk }) {
  const level = prestigeLevel(turtle);
  const next = nextPrestige(turtle);
  const ready = canPrestige(turtle);
  /**
   * THE NEXT MILESTONE, AND ONLY THE NEXT ONE. Asked for alongside hiding the
   * cap, and the two pull against each other: a list of every milestone ends
   * at the last one, which is the top of the ladder, which is the thing that
   * is meant to be unknown. Showing one at a time gives a player something to
   * climb towards without ever telling them how many are left.
   */
  const milestone = upcomingPrestigeBonus(level);
  return (
    <div className="tt-panel tt-prestige">
      <div className="tt-row">
        <span className="tt-label">♾️ Prestige</span>
        {/* NO " / MAX" HERE ANY MORE. This row read "12 / 500", which told
            every player the length of the ladder on the main screen - the one
            number the whole hide-the-cap change exists to keep. */}
        <span className="tt-rank">{level}</span>
      </div>
      <div className="tt-note">
        {level > 0
          ? <>He earns <b>{prestigeMult(turtle)}×</b> on everything, forever.</>
          : <>Max every track, then send him round again for a permanent bonus he keeps.</>}
      </div>
      {next ? (
        <>
          <div className="tt-note">
            Next: all four tracks back to rank 1, and <b>{next.mult}×</b> from then on.
          </div>
          {/* THE REAL REASON, not a guess at it. This button used to say
              "Needs every track at rank 10" whatever was actually wrong —
              including to players whose every track WAS at rank 10, which is
              what made the hidden requirement impossible to discover. */}
          <button className="tt-btn tt-prestige-btn" disabled={busy || !ready} onClick={onAsk}>
            {ready ? `Prestige ${next.level}` : prestigeBlockedReason(turtle)}
          </button>
        </>
      ) : (
        <div className="tt-note">The whole ladder climbed. There is nothing above this.</div>
      )}
      {milestone && (
        <div className="tt-note tt-milestone">
          Prestige <b>{milestone.level}</b> pays <b>{n(milestone.coins)}</b> coins.
        </div>
      )}
    </div>
  );
}

/**
 * WHAT HE HAS BROUGHT HOME, and what it has earned.
 *
 * The game's missing middle. Between hatching a turtle and maxing one there
 * was nothing to aim at but a number going up, so this is the ladder: five
 * landmarks across the whole arc, each paying one free rank.
 *
 * Sparse on purpose. Upgrades are the only real coin SINK in the game, and a
 * free rank every hundred thousand would have handed back most of the tree —
 * a reward that quietly removes the sink is an inflation setting wearing a
 * rosette. Five, widening as earning widens, keeps both.
 */
export function Milestones({ turtle }) {
  const lifetime = lifetimeOf(turtle);
  const passed = milestonesPassed(lifetime);
  const next = nextMilestone(turtle);
  const free = tokensAvailable(turtle);
  // A maxed turtle holding a free rank has nowhere to put it until he
  // prestiges — which is exactly the state a player ready to prestige is in,
  // so "spend one on any track below" would be wrong at the precise moment
  // most people read it. It is not lost; the ranks reset and it becomes
  // spendable again.
  const nowhere = TRACKS.every(tr => ranks(turtle)[tr.id] >= MAX_RANK);
  return (
    <div className="tt-panel tt-miles">
      <div className="tt-row">
        <span className="tt-label">🏅 Brought home</span>
        <span className="tt-value">{n(lifetime)}</span>
      </div>
      {next ? (
        <>
          <ProgressBar value={next.progress} tone="rank" />
          <div className="tt-note">
            {n(next.remaining)} more to <b>{next.name}</b> — a free rank on any track.
          </div>
        </>
      ) : (
        <div className="tt-note">Every milestone earned. He has seen the whole road.</div>
      )}
      <div className="tt-miles-row">
        {MILESTONES.map((m, i) => (
          <span key={m.at} className={`tt-mile ${i < passed ? 'got' : ''}`} title={m.name}>
            {i < passed ? '🏅' : '·'}
          </span>
        ))}
      </div>
      {free > 0 && (
        <div className="tt-free-note">
          <b>{free} free {free === 1 ? 'rank' : 'ranks'}</b> waiting.{' '}
          {nowhere
            ? 'Nowhere to spend it while he is maxed — it keeps until he goes round again.'
            : 'Spend one on any track below.'}
        </div>
      )}
    </div>
  );
}
