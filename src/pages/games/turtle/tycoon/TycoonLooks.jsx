/**
 * TycoonLooks — naming and dressing a turtle.
 *
 * Hatching a new one, the colour and pattern swatches, and the Look tab that
 * saves them. Grouped together because they are the same job seen twice: the
 * hatchery picks a look before there is a turtle, the Look tab changes one
 * afterwards, and both render the same swatches.
 */
import GearCloset from '../../../../components/GearCloset';
import Turtle from '../../../../components/Turtle';
import { RARE_COSMETICS, foundCosmetics } from '../../../../utils/turtle/turtleRewards';
import { SHELL_COLORS, PATTERNS, MAX_NAME_LEN, createTurtle, customizeTurtle, validateTurtleName, gearTier } from '../../../../utils/turtle/turtle';
import { equipItem } from '../../../../utils/economy/shop';
import { useState } from 'react';
import { Screen } from './TycoonChrome';

/**
 * The hatchery, which is also the tutorial.
 *
 * Deliberately the same screen rather than a walkthrough layered over an empty
 * game: the first thing anybody wants to do is make the turtle theirs, and
 * explaining the rules of a game you have not got a piece in yet is the worst
 * possible moment to explain them. The three lines under the button are the
 * whole game, and they are all anyone needs before their first quest.
 */
export function Hatchery({ uid, onDone, onBack, onTour }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(SHELL_COLORS[0].id);
  const [pattern, setPattern] = useState(PATTERNS[0].id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const hatch = async () => {
    const bad = validateTurtleName(name);
    if (bad) { setErr(bad); return; }
    setBusy(true);
    try { await createTurtle(uid, { name, color, pattern }); onDone(); }
    catch (e) { setErr(e?.message || 'Could not hatch him'); setBusy(false); }
  };

  return (
    <Screen onBack={onBack}>
      <div className="tt-stage">
        <Turtle color={color} pattern={pattern} mood="idle" size={200} />
      </div>
      <div className="tt-panel">
        <div className="tt-hatch-title">Your turtle is hatching</div>
        <input
          className="tt-input" value={name} maxLength={MAX_NAME_LEN}
          placeholder="Name him" onChange={e => { setName(e.target.value); setErr(null); }}
        />
        <Swatches color={color} pattern={pattern} setColor={setColor} setPattern={setPattern} />
        {err && <div className="tt-err">{err}</div>}
        <button className="tt-btn tt-primary" disabled={busy} onClick={hatch}>
          {busy ? 'Hatching…' : 'Hatch him'}
        </button>
      </div>
      <div className="tt-panel tt-teach">
        <div className="tt-teach-title">How this works</div>
        <button className="tt-btn tt-primary" onClick={onTour}>
          📖 Play the walkthrough — five minutes, nothing at stake
        </button>
        <div className="tt-teach-row"><span>🎒</span><p>
          He finds coins on his own, every hour, whether the app is open or not. Come
          back and empty his satchel — but it only holds so much, so a full one is
          coins he has stopped earning.
        </p></div>
        <div className="tt-teach-row"><span>🗺️</span><p>
          Send him on a quest and he is gone for real hours — two, six, twelve or a
          whole day. Longer trips pay far more and go wrong more often.
        </p></div>
        <div className="tt-teach-row"><span>⭐</span><p>
          Spend coins upgrading him. A new turtle is worth a couple of thousand a day;
          a fully upgraded one is worth about a hundred thousand.
        </p></div>
      </div>
    </Screen>
  );
}

/**
 * Colours and patterns, free ones and found ones.
 *
 * `found` is the list of rare ids this turtle has turned up in a chest; the
 * hatchery passes none, because a turtle that does not exist yet cannot have
 * found anything. Locked ones are SHOWN rather than hidden — a wardrobe with
 * gaps in it is a reason to send him out again, and a wardrobe you cannot see
 * is not a wardrobe.
 */
export function Swatches({ color, pattern, setColor, setPattern, found = [] }) {
  const colors = [...SHELL_COLORS, ...RARE_COSMETICS.filter(c => c.kind === 'color')];
  const patterns = [...PATTERNS, ...RARE_COSMETICS.filter(c => c.kind === 'pattern')];
  const locked = (id) => RARE_COSMETICS.some(c => c.id === id) && !found.includes(id);
  return (
    <>
      <div className="tt-swatches">
        {colors.map(c => (
          <button key={c.id} disabled={locked(c.id)}
            className={`tt-swatch ${color === c.id ? 'on' : ''} ${locked(c.id) ? 'locked' : ''}`}
            style={{ background: c.shell }} onClick={() => setColor(c.id)}
            aria-label={locked(c.id) ? `${c.name} — not found yet` : c.name}
            title={locked(c.id) ? `${c.name} — found in a chest` : c.name} />
        ))}
      </div>
      <div className="tt-patterns">
        {patterns.map(p => (
          <button key={p.id} disabled={locked(p.id)}
            className={`tt-pattern ${pattern === p.id ? 'on' : ''} ${locked(p.id) ? 'locked' : ''}`}
            onClick={() => setPattern(p.id)}>
            {locked(p.id) ? `🔒 ${p.name}` : p.name}
          </button>
        ))}
      </div>
    </>
  );
}

/** Renaming and repainting an existing turtle. */
export function Looks({ turtle, uid, userDoc, say, onSaved }) {
  const [name, setName] = useState(turtle.name);
  const [color, setColor] = useState(turtle.color);
  const [pattern, setPattern] = useState(turtle.pattern);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const dirty = name !== turtle.name || color !== turtle.color || pattern !== turtle.pattern;

  /** Bought kit is on the USER document, not the turtle's, because that is
   *  where the inventory it must be owned from lives. */
  const equip = async (slot, itemId) => {
    setBusy(true);
    try { await equipItem(uid, slot, itemId); }
    catch (e) { say(e?.message || 'Could not equip that'); }
    setBusy(false);
  };

  const save = async () => {
    setBusy(true);
    try { await customizeTurtle(uid, turtle, { name, color, pattern }); onSaved(); setErr(null); }
    catch (e) { setErr(e?.message || 'Could not save'); }
    setBusy(false);
  };

  return (
    <div className="tt-panel">
      <input className="tt-input" value={name} maxLength={MAX_NAME_LEN}
        onChange={e => { setName(e.target.value); setErr(null); }} />
      <Swatches color={color} pattern={pattern} setColor={setColor} setPattern={setPattern}
        found={foundCosmetics(turtle)} />
      {err && <div className="tt-err">{err}</div>}
      <button className="tt-btn" disabled={busy || !dirty} onClick={save}>
        {dirty ? 'Save' : 'Saved'}
      </button>
      <div className="tt-note">
        {foundCosmetics(turtle).length} of {RARE_COSMETICS.length} rare looks found.
        Locked ones turn up in chests out on the road — coins cannot buy them.
      </div>

      {/* The other half of looking like something: kit that is BOUGHT rather
          than found. Deliberately below the found looks and clearly separated,
          because the two are different economies and telling them apart is
          most of what makes the found ones worth finding. */}
      <div className="tt-teach-title gc-heading">Kit</div>
      <GearCloset
        animal="turtle"
        inventory={userDoc?.inventory || []}
        equipped={userDoc?.equipped || {}}
        onEquip={equip}
        busy={busy}
        preview={(
          <Turtle color={color} pattern={pattern} mood="idle" size={150}
            gear={gearTier(turtle).id} equipped={userDoc?.equipped} />
        )}
      />
    </div>
  );
}
