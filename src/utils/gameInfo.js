/**
 * gameInfo.js — the one place that knows what each game is called, plus the
 * room/route wiring for the games that have multiplayer rooms.
 *
 * GAME_LABELS must cover EVERY game key that can reach a screen: anything
 * passed to setActiveGame (which becomes a friend's "Playing …" status),
 * anything invitable, and anything shown in stats. A key missing from here
 * doesn't fail — it falls back to the raw key, so a friend playing Word Hunt
 * showed up as "Playing wordHunt". Four keys were missing that way.
 *
 * There is deliberately one map rather than one per screen. The status text,
 * the invite toast, the friends list and the stats rows each used to keep
 * their own, so a new game had to be remembered in four places and never was.
 * A test walks the source for game keys and fails if any lacks a label here.
 */
export const GAME_LABELS = {
  golf: 'Golf (Cards)',
  fivecrowns: 'Five Crowns',
  blackjack: 'Blackjack',
  craps: 'Craps',
  roulette: 'Roulette',
  slots: 'Tuttle Slot Time',
  dailyGolf: 'Golf',
  turtleTycoon: 'Turtle Tycoon',
  turtleWarfare: 'Turtle Warfare',
  dailyRacer: 'Daily Racer',
  wordHunt: 'Word Hunt',
  // Same game, second key: 'wordHunt' is what a friend's status is written
  // under, 'dailyWordHunt' is what the admin toggle, stats rows and score
  // collection are keyed by. Renaming the stored key would orphan every
  // score already saved, so both keys live here and resolve to one name.
  dailyWordHunt: 'Word Hunt',
  grandPrix: 'Grand Prix',
};

/** A game's display name, falling back to the key so nothing renders blank. */
export const gameLabel = (game) => GAME_LABELS[game] || game;

// Room wiring for the games you can host and join. Labels come from the map
// above so join/invite copy can't drift from status copy.
export const GAME_INFO = {
  golf: { label: GAME_LABELS.golf, collection: 'golfRooms', route: '/golf' },
  fivecrowns: { label: GAME_LABELS.fivecrowns, collection: 'fivecrownRooms', route: '/fivecrowns' },
  grandPrix: { label: GAME_LABELS.grandPrix, collection: 'grandPrixRooms', route: '/grand-prix' },
  // Word Hunt's friends rooms. Registering here is what makes them invitable,
  // joinable by code from the home screen's "Got a room code?" box, and
  // findable by findRoomByCode — all of which the mode shipped without,
  // reported as "we can't invite players in word hunt".
  wordHunt: { label: GAME_LABELS.wordHunt, collection: 'wordHuntRooms', route: '/word-hunt/friends' },
};
