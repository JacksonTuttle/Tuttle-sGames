/**
 * gamePlays.js — which games actually get played.
 *
 * ── WHY THE DECISIONS ARE IN THEIR OWN FILE ─────────────────────────────────
 *
 * Same arrangement as perfSample.js, and for the same reason: the Firestore
 * half of this is untestable in jsdom and uninteresting, while the parts that
 * can be got wrong — which statuses mean "played", what a document may be
 * called, and how a pile of rows becomes a ranking — are pure functions of
 * data. They live here next to their tests, and gamePlayLog.js does the wiring.
 *
 * ── WHY A DOCUMENT PER PLAYER PER DAY PER GAME ──────────────────────────────
 *
 * The obvious shape is one counter document per game — thirteen documents, each
 * incremented forever. It is rejected for two reasons.
 *
 * A shared counter is a WRITE-CONTENDED document: Firestore allows roughly one
 * sustained write a second to a single document, and every player who opens
 * Blackjack is writing to the same one. It would work for this family and fail
 * silently and unfixably if it ever did not.
 *
 * More importantly it cannot be BOUNDED. Every payout and every counter in this
 * app is guarded by a Firestore rule rather than by a check in the app, because
 * the API key ships in the bundle and anyone can write to the database from a
 * script with no browser involved. A single shared `plays` field can only be
 * guarded as "the new value is the old value plus one", which is a rule that
 * lets one script inflate a game's count forever, one write at a time. Keyed by
 * uid and day, a bogus write can only affect that player's own row for that
 * one day, and the ceiling below caps even that.
 *
 * This is exactly the shape perfSamples uses, and the reasoning is copied from
 * it deliberately — two collections in the same app that answer "how much did
 * this happen today" should not be built two different ways.
 */
import { GAME_LABELS, gameLabel } from '../gameInfo';

/**
 * Statuses that mean somebody is actually PLAYING, not standing next to it.
 *
 * setActiveGame carries five statuses in this app. Getting the split wrong in
 * either direction is a quiet wrong answer rather than a crash — counting
 * 'lobby' makes every room game look more popular than it is, because you pass
 * through a lobby on the way to every single round; missing 'friends' loses
 * Word Hunt's entire multiplayer mode.
 *
 * An ALLOWLIST rather than a denylist, with a test that walks the source for
 * every status actually passed to setActiveGame and fails if one is missing
 * from either list. A denylist quietly counts anything new, and "new status
 * added, stats silently wrong" is not a failure anybody would notice.
 */
export const PLAYING_STATUSES = ['playing', 'friends'];

/**
 * Statuses that are deliberately NOT a play. Kept as a list rather than
 * "everything else" so the test above can tell an unclassified status from one
 * that was considered and excluded.
 *
 *  - lobby    — waiting for the host; the round itself sets 'playing' after.
 *  - watching — sitting at a blackjack table without a seat.
 *  - shopping — the shop, which is not a game and carries no game key anyway.
 */
export const NON_PLAYING_STATUSES = ['lobby', 'watching', 'shopping'];

export const isPlayingStatus = (status) => PLAYING_STATUSES.includes(status);

/** Every game key that may be counted. The rules pin the same list. */
export const COUNTABLE_GAMES = Object.keys(GAME_LABELS);

/**
 * The most one player's row for one game on one day may claim.
 *
 * A ceiling, not a guess at behaviour: it exists so a forged write cannot make
 * one game look like the whole app. Nobody opens the same game five hundred
 * times between midnights, and a real player who somehow did would only have
 * their own row for that day stop climbing.
 */
export const MAX_PLAYS_PER_DAY = 500;

/**
 * The document id, which IS the bound — the rule checks the id matches the uid,
 * day and game inside, so a client cannot write a row that claims to be
 * somebody else's or another day's.
 *
 * No game key or day string contains an underscore, so this stays unambiguous;
 * nothing parses it back apart either way, because the rule compares against
 * the fields rather than splitting the id.
 */
export const playIdFor = (uid, day, game) => `${uid}_${day}_${game}`;

/**
 * Merge the two Word Hunt keys before ranking.
 *
 * 'wordHunt' and 'dailyWordHunt' are the SAME GAME under two stored keys — see
 * the note in gameInfo.js, where renaming either would orphan saved scores. Two
 * rows called "Word Hunt" sitting at different places in a "most played" table
 * is not a ranking, it is a bug that looks like data.
 */
export const CANONICAL_GAME = { dailyWordHunt: 'wordHunt' };
export const canonicalGame = (game) => CANONICAL_GAME[game] || game;

/**
 * Turn the raw rows into the ranking the panel shows.
 *
 * PLAYS AND PLAYERS, both, because either alone is misleading in a family this
 * size. Turtle Tycoon opened four hundred times by one person is a different
 * fact from Blackjack opened four hundred times by five people, and "most
 * frequently played" without the second number reads as the first being the
 * most popular game in the app when it is one person's habit.
 *
 * Sorted here rather than by Firestore: a `where + orderBy` needs a composite
 * index, and this repo has no firestore.indexes.json — the workflow ships rules
 * only, so such an index exists only if somebody made it by hand in the console
 * and the query simply fails at runtime until they do. golfTournamentStore.js
 * was rewritten to sort client-side after that bit once.
 *
 * ── AND `byPlayer`, WHICH IS THE QUESTION UNDERNEATH THE QUESTION ───────────
 *
 * "I want to know who all plays it, and how many times."
 *
 * A count of DIFFERENT people answers "is this one person's habit" and stops
 * there. Which people, and how many times each, is what actually gets acted on
 * — it is the difference between "five people play Blackjack" and "four of them
 * opened it once in a month and one plays it every night". Same reasoning that
 * put `players` next to `plays` in the first place, one step further along.
 *
 * Uids, not names: this file is pure and knows nothing about profiles. The
 * panel resolves them, because it is the half that can read users/{uid}.
 */
export function rankGames(rows) {
  const byGame = new Map();
  for (const r of rows || []) {
    const game = canonicalGame(r?.game);
    if (!game) continue;
    const n = Number(r.n);
    // A row with a missing or nonsensical count still proves somebody played,
    // so it counts as one rather than as nothing or as NaN.
    const plays = Number.isFinite(n) && n > 0 ? Math.min(n, MAX_PLAYS_PER_DAY) : 1;
    const e = byGame.get(game)
      || { game, label: gameLabel(game), plays: 0, players: new Map(), lastDay: '' };
    e.plays += plays;
    // A row with no uid still counts toward the total — somebody played it —
    // but it cannot be attributed, so it is not invented as a player. Summing
    // byPlayer and comparing it to `plays` is therefore not a valid check, and
    // a panel that did so would be reporting on the data's completeness rather
    // than on who plays what.
    if (r.uid) e.players.set(r.uid, (e.players.get(r.uid) || 0) + plays);
    if (r.day && r.day > e.lastDay) e.lastDay = r.day;
    byGame.set(game, e);
  }
  return [...byGame.values()]
    .map(e => ({
      ...e,
      players: e.players.size,
      // Busiest first, then by uid so two people on the same count cannot
      // swap places between loads and read as the numbers moving.
      byPlayer: [...e.players.entries()]
        .map(([uid, plays]) => ({ uid, plays }))
        .sort((a, b) => b.plays - a.plays || a.uid.localeCompare(b.uid)),
    }))
    // Most played first; ties broken by name so the order cannot flicker
    // between loads, which reads as the numbers moving when they have not.
    .sort((a, b) => b.plays - a.plays || a.label.localeCompare(b.label));
}
