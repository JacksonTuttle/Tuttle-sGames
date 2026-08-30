/**
 * meterLook.js — the swing meter's coloured bands, as a CSS gradient.
 *
 * ── WHY THIS IS NOT INLINE IN THE SCENE ANY MORE ────────────────────────────
 *
 * It was, and there was exactly one copy, which was fine right up until the
 * walkthrough needed to draw the same meter. A tutorial that hand-draws its own
 * approximation of the bands is teaching a meter the game does not have — and
 * the failure is silent, because a plausible-looking gradient still looks like
 * a swing meter. The one that bit this repo before was a tutorial claiming a
 * sprite changed with tier when only a class name did.
 *
 * So the bands come from one function, fed by the same meterProfile() the
 * physics uses to judge the shot. The picture and the judgement cannot disagree
 * because they are the same numbers.
 */

/**
 * The meter's background for a given profile.
 *
 * Positions are percentages across the track, with 50% the centre. `green`,
 * `yellow` and `orange` in a profile are HALF-widths on a -1..1 needle scale,
 * so a half-width of 0.14 is 7% of the track either side of centre — hence the
 * factor of 50 rather than 100.
 */
export function meterGradient(profile) {
  const g = 50 * profile.green, y = 50 * profile.yellow, o = 50 * profile.orange;
  const at = (v) => v.toFixed(1);
  return 'linear-gradient(90deg,'
    + ` #ef4444 0%, #ef4444 ${at(50 - o)}%, #f97316 ${at(50 - o)}%, #f97316 ${at(50 - y)}%,`
    + ` #facc15 ${at(50 - y)}%, #facc15 ${at(50 - g)}%, #4ade80 ${at(50 - g)}%, #4ade80 ${at(50 + g)}%,`
    + ` #facc15 ${at(50 + g)}%, #facc15 ${at(50 + y)}%, #f97316 ${at(50 + y)}%, #f97316 ${at(50 + o)}%,`
    + ` #ef4444 ${at(50 + o)}%, #ef4444 100%)`;
}
