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
  // ── Loot-box only (see utils/lootItems.js) ──
  trail_ember: '#fb923c', trail_mint: '#6ee7b7', trail_plum: '#c084fc',
  trail_sand: '#d6c39a', trail_blood: '#991b1b',
  // ── Mythic box ──
  trail_quasar: '#f0abfc', trail_eclipse: '#111827', trail_solstice: '#fbbf24',
  trail_pulsar: '#bfdbfe', trail_zenith: '#67e8f9', trail_singularity: '#0b0b12',
  // ── Eternal box ──
  trail_aeon: '#d4af37', trail_empyrean: '#e0f2fe', trail_seraph: '#fff7ed',
  trail_covenant: '#f472b6', trail_judgement: '#fde68a', trail_infinity: '#c7d2fe',
  // ── The floor of each tier (see the notes in lootItems.js) ──
  // ONLY the two commons are flat. A legendary or mythic trail gets a RAMP —
  // that is what tells one from a common at a glance now that the cheap end of
  // both tiers is no longer animated, and it was worth catching: four of the
  // new ones were flat here, which made the dearest new trail read plainer
  // than the 470-coin one two rows above it on the shop shelf.
  trail_soot: '#44403c', trail_chalk: '#e7e5e4',
};

export const TRAIL_GRADIENTS = {
  trail_fire:  ['#fde047', '#f97316', '#dc2626'],
  trail_ice:   ['#ffffff', '#7dd3fc', '#0284c7'],
  trail_toxic: ['#ecfccb', '#a3e635', '#4d7c0f'],
  // ── Loot-box only ──
  trail_sea:       ['#ecfeff', '#67e8f9', '#0e7490'],
  trail_dusk:      ['#fcd34d', '#f472b6', '#4c1d95'],
  trail_aurora:    ['#4ade80', '#a855f7', '#1e1b4b'],
  trail_venom:     ['#bef264', '#65a30d', '#0a0a0a'],
  trail_starlight: ['#ffffff', '#fcd34d', '#312e81'],
  // ── Legendary, at the box's floor ──
  // Ramps rather than flat colours, because that is what has always separated
  // a legendary trail from a common one at a glance — the five dear legendaries
  // animate, and these do not, so the ramp is what is left to mark them out.
  trail_wildfire:    ['#fff1a8', '#f97316', '#7f1d1d'],
  trail_glacierfall: ['#ffffff', '#93c5fd', '#1e3a8a'],
  trail_verdigris:   ['#d9f2e6', '#43a894', '#0f3d33'],
  trail_solarwind:   ['#fff6d6', '#ffd07a', '#b45309'],
  // ── Mythic, at the box's floor ──
  trail_starfall:    ['#ffffff', '#c4b5fd', '#1e1b4b'],
  trail_voidlight:   ['#f3ecff', '#cbb7f5', '#2e1065'],
  trail_lodestar:    ['#fffdf2', '#ffe9a8', '#a16207'],
  trail_magnetar:    ['#eaf6ff', '#4aa8ff', '#102a55'],
};

/** Stops to draw for a shop preview swatch: a gradient's full ramp, or a
 *  flat skin's single color. */
export const TRAIL_PREVIEW = Object.fromEntries([
  ...Object.entries(TRAIL_COLORS).map(([id, c]) => [id, [c]]),
  ...Object.entries(TRAIL_GRADIENTS),
]);
