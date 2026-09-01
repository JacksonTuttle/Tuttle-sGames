/**
 * nameTag.js — what the floating label over a rival's car actually says.
 *
 * ── WHY THIS IS NOT INSIDE THE COMPONENT ────────────────────────────────────
 *
 * The tag is a canvas texture on a three.js sprite inside an @react-three/fiber
 * <Canvas>, which does not render in jsdom at all. So while the label lived in
 * the component there was no way to ask it what it says short of driving a real
 * browser into a real multiplayer race — and the label had been quietly wrong
 * the whole time it existed, printing "Jackson Tutt" for "Jackson Tuttle"
 * because it hard-cut the display name at twelve characters.
 *
 * The two functions here are the entire question ("what text, at what size"),
 * and both are plain enough to check.
 */
import { shortName } from '../../../../utils/format';

/** Widest the text may draw inside the 256px pill, leaving the stroke room. */
export const MAX_TEXT_PX = 224;
export const MAX_FONT_PX = 30;
/** Below this a name is unreadable at racing distance; better to let it clip. */
export const MIN_FONT_PX = 14;

/**
 * The name as it appears over the car: first name, last initial.
 *
 * Asked for directly — "when it is displaying a humans name above the car, can
 * it just be the first name and last name initial?" — and it is the same
 * shortName the standings table and the results screen use, so a driver reads
 * identically in the pack and in the list beside it.
 */
export function tagText(name) {
  return shortName(name) || 'Player';
}

/**
 * The largest font size at which `text` fits the pill, measured rather than
 * assumed.
 *
 * A fixed size plus a character cut is what produced "Jackson Tutt", and a
 * shorter cut only moves the same failure to a different name. Names are not a
 * fixed width — "Al B." and "Bartholomew W." are both legitimate — so the text
 * has to set the size. Canvas metrics are exact; the alternative is picking a
 * number that happens to suit the names in the family today.
 */
export function fitFontSize(measure, text, max = MAX_TEXT_PX) {
  let size = MAX_FONT_PX;
  while (size > MIN_FONT_PX && measure(size, text) > max) size -= 1;
  return size;
}
