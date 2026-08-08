/** Golf-trail cosmetic colors, shared by the in-game Trail renderer
 *  (DailyGolfScene) and the shop preview (ShopPage) so the two can never
 *  disagree about what a skin looks like.
 *
 *  Flat skins are a single color; gradient skins blend head → tail across
 *  their stops. 'trail_rainbow' is deliberately absent — it cycles hue over
 *  time and is special-cased in both renderers. */

export const TRAIL_COLORS = {
  trail_red: '#ef4444', trail_blue: '#3b82f6',
  trail_green: '#22c55e', trail_purple: '#a855f7', trail_gold: '#fbbf24',
  trail_pink: '#ec4899', trail_cyan: '#22d3ee', trail_ghost: '#f8fafc',
};

export const TRAIL_GRADIENTS = {
  trail_fire:  ['#fde047', '#f97316', '#dc2626'],
  trail_ice:   ['#ffffff', '#7dd3fc', '#0284c7'],
  trail_toxic: ['#ecfccb', '#a3e635', '#4d7c0f'],
};

/** Stops to draw for a shop preview swatch: a gradient's full ramp, or a
 *  flat skin's single color. */
export const TRAIL_PREVIEW = Object.fromEntries([
  ...Object.entries(TRAIL_COLORS).map(([id, c]) => [id, [c]]),
  ...Object.entries(TRAIL_GRADIENTS),
]);
