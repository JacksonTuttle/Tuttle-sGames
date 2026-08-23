/**
 * tierLook.js — what an upgrade LOOKS like.
 *
 * ── THE TIERS WERE ALREADY NAMED AFTER MATERIALS AND NOTHING WAS MADE OF THEM
 *
 * base.js has called them Rough, Stone, Bronze, Silver and Gold since the
 * catalogue was written, and until now the only thing that changed when you
 * poured two million coins into a tower was the colour of the thin frame round
 * its button. The sprite was identical at level 1 and level 15. A base
 * somebody had spent a month on looked exactly like the one the game hands out
 * on day one, which is a strange thing for a game whose whole loop is
 * upgrading.
 *
 * So the materials get drawn. This file is the palette and nothing else — the
 * shapes live beside the sprites that use them, in BuildingArt and TroopArt.
 *
 * ── WHY IT IS A SHARED FILE ─────────────────────────────────────────────────
 *
 * Both halves of the game upgrade, and a Footsoldier at the top of their
 * ladder standing next to a maxed Bolt Tower should be wearing the same gold.
 * Two copies of five hex codes would agree for about a week.
 *
 * ── WHAT THE COLOURS HAVE TO SURVIVE ────────────────────────────────────────
 *
 * A cell is about twenty-two pixels on the narrowest phone this is played on,
 * so anything that only reads when you lean in does not exist. That rules out
 * pips, numbers and fine detail, and leaves two channels: the colour of an
 * area big enough to see, and the SHAPE of the thing. Both are used — see the
 * tier gates in BuildingArt — and this file feeds the first.
 *
 * ROUGH IS NOT A METAL, deliberately. A level 1 building is meant to look
 * unfinished rather than made of something cheap, so tier 1 keeps the drab
 * mortar the sprites were already drawn with and the metals start at Stone.
 * That also means every base already built looks exactly as it did until the
 * first upgrade lands, which is the honest place for the change to show.
 */

/** By tier, 1..5 — see TIER_NAMES in base.js, which these are named after. */
export const TIER_METAL = ['#8d8577', '#aeb6bf', '#c9803c', '#dde5ee', '#f2c744'];

/** The shaded side of the same material, for edges and studs. */
export const TIER_SHADE = ['#6d6559', '#7f868f', '#8f5a29', '#9aa5b2', '#b8912a'];

/** A tier's material, or the sprite's own colour where the tier has none. */
export const metalOf = (tier, fallback) => TIER_METAL[(tier || 1) - 1] || fallback;
export const shadeOf = (tier, fallback) => TIER_SHADE[(tier || 1) - 1] || fallback;

/**
 * WHAT CHANGES AT WHICH TIER, as one table rather than as `tier >= 3` scattered
 * through two files of SVG.
 *
 * Spread out on purpose: something changes at every step, and no step changes
 * everything. Four upgrades that each do a little beat one that does a lot and
 * three that do nothing, which is what a level number alone feels like.
 */
export const TIER_GATES = {
  /** Stone and up: the material shows at all. */
  metal: 2,
  /** Bronze and up: it is built on something — a wider footing, a thicker rim. */
  footing: 3,
  /** Silver and up: a second barrel, a second flag, a helmet. The silhouette
   *  changes, which is the only cue that survives being small. */
  twin: 4,
  /** Gold: the crest. One building on a board in a hundred earns this. */
  crest: 5,
};

/** Whether a tier has reached a gate. */
export const at = (tier, gate) => (tier || 1) >= TIER_GATES[gate];
