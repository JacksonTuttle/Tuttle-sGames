/**
 * placementSettlers.js - the functions that actually pay a placement.
 *
 * -- WHY THIS IS A SEPARATE FILE --------------------------------------------
 *
 * It exists entirely to keep 47kB out of the home screen's bundle.
 *
 * placementRecap.js used to hold a table of `{ key, label, settle }`, which
 * meant it imported every settler; GamesPage imports placementRecap for the
 * labels and the localStorage helpers, so the entry chunk statically pulled in
 * golfTournamentStore, golfTournament, dailyGolf, dailyRacer and
 * dailyWordHunt. None of that is needed to draw a menu - the settlers are
 * called once, inside one effect, after the page is already on screen.
 *
 * The first load had been pinned at its budget for several ships with sixty-six
 * bytes of room because of this, so every change was arriving into a gate it
 * could not pass.
 *
 * -- ONE ORDERING, NOT TWO ---------------------------------------------------
 *
 * The order and the names stay in placementRecap.js, and this rebuilds the
 * table from them. Two hand-maintained lists would drift, and the failure mode
 * of that is a game whose prizes silently stop being settled - which is exactly
 * the kind of thing that goes unnoticed for weeks.
 */
import { PLACEMENT_GAME_KEYS } from './placementRecap';
import { settleDailyPlacements, settleWeeklyPlacements } from './golf/dailyGolf';
import { settleTournamentPrizes } from './golf/golfTournamentStore';
import { settleDailyRacerPlacements } from './daily/dailyRacer';
import { settleDailyWordHuntPlacements } from './daily/dailyWordHunt';

const SETTLERS = {
  dailyGolf: settleDailyPlacements,
  weeklyGolf: settleWeeklyPlacements,
  dailyRacer: settleDailyRacerPlacements,
  dailyWordHunt: settleDailyWordHuntPlacements,
  golfTournament: settleTournamentPrizes,
};

/** The display order, with each game's settler attached. */
export const PLACEMENT_GAMES = PLACEMENT_GAME_KEYS.map(g => ({ ...g, settle: SETTLERS[g.key] }));
