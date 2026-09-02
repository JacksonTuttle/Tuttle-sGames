
/**
 * placementRecap.js — what a player won while they were away, and whether they
 * have been told.
 *
 * ── WHY IT IS NOT PART OF THE GAMES PAGE ────────────────────────────────────
 *
 * It sat at the top of GamesPage.jsx, which gave that file three unrelated
 * reasons to change: a new game card, a layout tweak, and the policy on
 * announcing prizes. This is the third one, and it is the only one with rules
 * in it.
 *
 * ── WHAT IT IS FOR ──────────────────────────────────────────────────────────
 *
 * Placements settle when the app opens — the round finished hours ago on
 * somebody else's phone — so the only chance to TELL the winner is the next
 * time they look. That makes announcing it a stateful problem: the prize has
 * to survive a reload before it is seen, and it must not be announced twice.
 *
 * Two localStorage keys carry that. `placementRecap_<uid>` is what is waiting
 * to be shown; `placementSeen_<uid>` is what already has been, keyed by the
 * period the prize was for. The second is why a settle hands back `ids` at
 * all: without a name on a prize there is nothing to compare, and the popup
 * falls back to announcing it again.
 *
 * `unannounced` deliberately lets a NAMELESS row through. A prize dropped in
 * silence is worse than one announced twice, so the check fails open — which
 * is exactly why placementIds.test.js exists to make sure the names keep
 * arriving.
 */
/**
 * Fixed display order for the placement-claim modal queue - shown one at a
 * time, after the Daily Bonus modal (if any), each as its own popup.
 *
 * -- KEYS AND LABELS ONLY. THE SETTLERS LIVE NEXT DOOR ------------------------
 *
 * This list used to carry a `settle` function per game, which meant importing
 * every settler here - and GamesPage imports this file, so the home screen
 * statically pulled in golfTournamentStore, golfTournament, dailyGolf,
 * dailyRacer and dailyWordHunt. That is 47kB of source in the entry chunk to
 * draw a menu, and the first load had been sitting at its budget ceiling with
 * sixty-six bytes to spare because of it.
 *
 * The settlers are only ever CALLED inside one effect, so they are in
 * placementSettlers.js and fetched with an import(). What stayed here is what
 * render needs: the order, and the names. See PLACEMENT_GAMES there, which
 * rebuilds this list with its settlers attached so there is still exactly one
 * ordering rather than two that have to be kept in step.
 */
export const PLACEMENT_GAME_KEYS = [
  { key: 'dailyGolf', label: 'Daily Golf' },
  { key: 'weeklyGolf', label: 'Weekly Golf' },
  { key: 'dailyRacer', label: 'Daily Racer' },
  { key: 'dailyWordHunt', label: 'Word Hunt' },
  // The tournament pays here rather than on its own hub, so a player who has
  // not opened the golf menu in three days still gets told. It is the only
  // one of these that also pays for MAKING THE CUT, which is why the summary
  // below knows about a fourth kind of placement.
  { key: 'golfTournament', label: 'Golf Tournament' },
];

/** The game a stored recap row belongs to, looked up rather than stored, so a
 *  renamed game does not leave an old name sitting in somebody's localStorage. */
export const PLACEMENT_LABELS = Object.fromEntries(PLACEMENT_GAME_KEYS.map(g => [g.key, g.label]));

/**
 * ── AN UNCLAIMED RECAP IS WRITTEN DOWN ──────────────────────────────────────
 *
 * Settling is a WRITE. By the time the popup could appear the coins are in the
 * account and the watermark has moved, so asking again correctly answers
 * "nothing owed" — the announcement gets exactly one chance.
 *
 * It used to live in component state alone, which made that chance a race.
 * Anything that took this screen away before the settle resolved threw the only
 * copy away: switching to the Friends tab, the app being backgrounded, a slow
 * read landing after a tap. The player was paid in full and never told, and
 * could not be told later, because the money really is already theirs.
 *
 * Worst for the tournament, whose prize is the biggest in the game and lands
 * three days after the round that earned it, with nothing on screen to connect
 * it to. From the outside that is "I made the cut and never got anything",
 * while the coins sit in the balance.
 */
export const RECAP_KEY = (uid) => `placementRecap_${uid}`;

export function readRecap(uid) {
  if (!uid) return [];
  try {
    const rows = JSON.parse(localStorage.getItem(RECAP_KEY(uid)) || '[]');
    return Array.isArray(rows) ? rows.filter(r => r && r.key && r.coins > 0) : [];
  } catch { return []; }
}

export function writeRecap(uid, rows) {
  if (!uid) return;
  try {
    if (rows.length) localStorage.setItem(RECAP_KEY(uid), JSON.stringify(rows));
    else localStorage.removeItem(RECAP_KEY(uid));
  } catch { /* best-effort; the popup still shows this time round */ }
}

/** Fold today's winnings into whatever is still waiting to be shown, so two
 *  visits that each settle something do not lose the earlier one. */
export function mergeRecap(waiting, fresh) {
  const by = new Map(waiting.map(r => [r.key, { ...r }]));
  for (const row of fresh) {
    const cur = by.get(row.key);
    if (!cur) { by.set(row.key, { ...row }); continue; }
    for (const f of ['wins', 'seconds', 'thirds', 'cuts', 'coins']) {
      cur[f] = (cur[f] || 0) + (row[f] || 0);
    }
    cur.ids = [...new Set([...(cur.ids || []), ...(row.ids || [])])];
  }
  return [...by.values()];
}

/**
 * ── WHAT HAS ALREADY BEEN ANNOUNCED ─────────────────────────────────────────
 *
 * THE REPORT: "I have clicked Nice! multiple times now, it keeps popping back
 * up." For the tournament's ten thousand, over and over.
 *
 * The record above is a record of what is WAITING to be shown, and it is
 * cleared the moment the popup renders — which is correct and was not enough.
 * It carries no idea of WHICH prize it was, so the whole thing rests on the
 * settlers never reporting the same win twice. They are built not to: each one
 * advances a watermark on the player's own document in the same write that
 * pays, and reads it back before deciding what is owed. Every scenario I could
 * build against that code settles once and answers null for ever after — a
 * plain repeat, a catch-up across four tournaments, a run of visits, and a run
 * where every write is refused.
 *
 * So I could not reproduce it, and that is exactly why this exists. A
 * "have I shown this yet" flag with no name on it can only ever be as reliable
 * as the thing feeding it, and there are ways for that feed to stutter that no
 * test on this machine can stage: a getDoc served from a stale local cache on
 * a phone that has been asleep, the same account open on a second device, a
 * clock that disagrees about what day it is. Any one of those turns a prize
 * that was announced into a prize that is announced again, and again, with
 * nothing anywhere able to say it has been seen before.
 *
 * So the prizes get names. Each settler now hands back the ids it paid for —
 * the tournament, the week, the day — and an id that has been announced is
 * never announced again. That does not depend on the settler being perfectly
 * quiet, only on it being honest about what it just paid, which is a much
 * easier thing to be right about.
 *
 * IT DOES NOT HIDE A DOUBLE PAYMENT, which was the thing to check before
 * writing it. A second payment for one tournament would need the watermark to
 * move backwards, and the security rule refuses a write that does not strictly
 * advance it. A repeated REPORT therefore means one payment reported twice —
 * so the second report is the thing that is wrong, and dropping it is right.
 */
export const SEEN_KEY = (uid) => `placementSeen_${uid}`;

/** Enough for a couple of months of every game at once, and small enough that
 *  it can never be the thing that fills a phone's storage quota. */
export const SEEN_MAX = 60;

export function readSeen(uid) {
  if (!uid) return [];
  try {
    const ids = JSON.parse(localStorage.getItem(SEEN_KEY(uid)) || '[]');
    return Array.isArray(ids) ? ids.filter(v => typeof v === 'string') : [];
  } catch { return []; }
}

/** Newest last, oldest dropped. Trimming the FRONT matters: ids are ordered by
 *  when they were announced, so the ones at risk of coming back are the recent
 *  ones, and those are the ones kept. */
export function addSeen(uid, ids) {
  if (!uid || !ids.length) return;
  try {
    const next = [...new Set([...readSeen(uid), ...ids])].slice(-SEEN_MAX);
    localStorage.setItem(SEEN_KEY(uid), JSON.stringify(next));
  } catch { /* best-effort, same as the record above */ }
}

/** Every prize in a row, named. The game key is in there so two games that
 *  both count in dates cannot silence each other. */
export const idsOf = (row) => (row.ids || []).map(id => `${row.key}:${id}`);

/**
 * Rows worth announcing: anything whose prizes have not all been announced
 * before.
 *
 * A row with NO ids at all is let through. That is the honest fallback for a
 * settler that does not name what it paid — better a popup that might repeat
 * than a prize silently dropped, which is the failure this whole area exists
 * to prevent.
 */
export function unannounced(rows, seen) {
  const known = new Set(seen);
  return rows.filter(r => {
    const ids = idsOf(r);
    return ids.length === 0 || ids.some(id => !known.has(id));
  });
}

/** "winning twice, 2nd place once" — plain-language placement recap, with
 *  zero-count placements skipped. Pairs with the game's own label to read
 *  as e.g. "You won 1,250 coins for winning Daily Golf twice, 2nd place
 *  in Daily Golf once". */
export function placementSummary({ wins, seconds, thirds, cuts }) {
  const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n}×`);
  const parts = [];
  if (wins)    parts.push(`🥇 winning ${times(wins)}`);
  if (seconds) parts.push(`🥈 2nd place ${times(seconds)}`);
  if (thirds)  parts.push(`🥉 3rd place ${times(thirds)}`);
  // Only the tournament pays for this, and it is not a placing — a player can
  // make the cut and win, so it reads alongside the others rather than
  // instead of them.
  if (cuts)    parts.push(`⛳ making the cut ${times(cuts)}`);
  return parts.join(', ');
}
