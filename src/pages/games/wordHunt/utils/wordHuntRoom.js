/**
 * wordHuntRoom.js — a Word Hunt room shared by up to six friends, and the
 * end-of-round reveal.
 *
 * ── NO FIRESTORE IN HERE, ON PURPOSE ────────────────────────────────────────
 *
 * Everything below is a pure function of the entries handed to it. The room's
 * rules — who won, whose word was unique, what order the reveal plays in — are
 * the part worth being sure about, and they are impossible to be sure about
 * inside a component that also owns a snapshot listener, a 90-second timer and
 * a canvas. The wiring lives in wordHuntRoomStore.js; the thinking lives here
 * and is tested against tables.
 *
 * ── THE REVEAL, WHICH IS THE POINT OF THE MODE ──────────────────────────────
 *
 * Asked for explicitly, modelled on how the Netflix word game does it, and the
 * ORDER is the whole trick:
 *
 *   1. Every word that MORE THAN ONE person found, one word at a time, with
 *      all of its finders shown together. This is the part that makes a room
 *      feel like a room — you see that four of you spotted RATES, and you see
 *      it at the same moment they do.
 *   2. Then each player's UNIQUE words, one player at a time. This is where
 *      the round is actually won, and it lands harder after the shared words
 *      because by then you know what everybody had in common.
 *   3. Then the winner.
 *
 * Shared before unique, never interleaved. The reason is that a unique word is
 * only interesting once you know nobody else has it, and "nobody else has it"
 * is a fact the player only has after the shared list is exhausted.
 */
import { scoreForWord } from './gameLogic';

/**
 * TEN IS THE CAP, raised from six because a room filled up.
 *
 * The old comment said a seventh "would not fit the lobby or the reveal", and
 * the lobby part was simply wrong — it is a vertical list that scrolls, and it
 * was checked at 390px with ten in it before this moved.
 *
 * THE REVEAL IS THE REAL COST and it is worth knowing: it walks each player's
 * unique words in turn at 2,200ms a card, so ten players make the per-player
 * phase about twice as long as six did. That is the price of a bigger room
 * rather than a bug, it only happens on rounds where people actually found
 * unique words, and any phone can tap through it.
 */
export const MAX_ROOM_PLAYERS = 10;

/** How long the room waits for a straggler's words before revealing anyway. */
export const SUBMIT_GRACE_MS = 6000;

/**
 * Normalise one player's submitted words.
 *
 * Upper-cased and de-duplicated, because the reveal groups by the word itself
 * and two players who found the same word must land in the same bucket however
 * their client happened to case it. De-duplicating per player also stops one
 * person's double-submit from inflating their own score.
 */
export function cleanWords(words) {
  const seen = new Set();
  for (const w of words || []) {
    const up = String(w || '').trim().toUpperCase();
    if (up) seen.add(up);
  }
  return [...seen];
}

/**
 * Score one entry from its words, rather than trusting a submitted total.
 *
 * The client that found the words also reports the score, and it would be
 * simpler to believe it. This does not, and the reason is not that a family
 * member is going to cheat — it is that the score shown beside somebody's name
 * during the reveal should be derived from the words being shown beside their
 * name, or the two can disagree on screen and there is no way to tell which is
 * wrong.
 */
export function scoreEntry(entry) {
  return cleanWords(entry?.words).reduce((sum, w) => sum + scoreForWord(w), 0);
}

/**
 * Group every word in the room by who found it.
 *
 * @returns Map<word, uid[]> with the uid lists in stable player order.
 */
export function wordFinders(entries) {
  const finders = new Map();
  for (const e of entries || []) {
    for (const w of cleanWords(e.words)) {
      if (!finders.has(w)) finders.set(w, []);
      finders.get(w).push(e.uid);
    }
  }
  return finders;
}

/**
 * The reveal, as an ordered list of steps a screen can play one at a time.
 *
 * Steps are data rather than animation, so the ordering can be asserted in a
 * test and the screen only has to decide how long to hold each one. Shapes:
 *
 *   { kind: 'shared', word, points, finders: [uid], everyone }  phases 1 and 2
 *   { kind: 'player', uid, words: [{word, points}], points }     phase 3
 *   { kind: 'winner', uid, score, tied: [uid] }                  phase 4
 *
 * ── "EVERYONE FOUND" USED TO BE A LIE ───────────────────────────────────────
 *
 * "The wording of 'everyone found' isn't always right. Say 3 people are in a
 * lobby and only two find the word - it still says everyone found."
 *
 * It did, because a word was called shared the moment MORE THAN ONE person had
 * it, and the screen printed one heading over the whole group. In a pair that
 * is the same sentence; from three up it is simply false, and it was false on
 * the most-read card of the round.
 *
 * So the shared half is now split in two, and in the order it was asked for:
 * the words EVERY player found, then the ones only some of them shared, then
 * the unique lists. `everyone` is the flag the heading reads - true only when
 * the finder count equals the number of players being revealed.
 *
 * ONE STEP KIND FOR BOTH, deliberately. The reveal's step COUNTER is the
 * room's shared clock: the host writes `revealStep`, every phone catches up to
 * it one at a time, and the hold and the late-entry adoption are all indexed
 * off it. Splitting this into a new kind would have changed nothing a player
 * sees and everything about a number four files depend on.
 *
 * ── THE ORDERING RULES, AND WHY EACH ONE IS DELIBERATE ──────────────────────
 *
 * Shared words come out SHORTEST FIRST. The instinct is longest first, because
 * long words are worth more — but the shared list is the warm-up, and opening
 * on the best word in the room and descending is a reveal that gets duller as
 * it goes. Short to long builds.
 *
 * Unique words go LONGEST FIRST within a player, for the opposite reason: a
 * player's own list is a short burst, and the biggest word is the one they want
 * to see first.
 *
 * Players are revealed in ASCENDING score order, so the person who won is
 * last, immediately before the winner card. Revealing the winner's haul first
 * and then working down to whoever found two three-letter words is a countdown
 * that ends on its weakest note.
 *
 * Ties in any of these orderings fall back to the word itself or the uid, so
 * that the same round always reveals the same way — every player is running
 * this independently on their own phone, and a reveal that ordered itself
 * differently on each screen would have people cheering at different moments.
 */
export function buildReveal(entries) {
  const list = (entries || []).filter(e => e && e.uid);
  const finders = wordFinders(list);
  const steps = [];

  /**
   * Everyone's words first, then the part-shared ones, each shortest first.
   *
   * The denominator is the number of entries THIS REVEAL WAS BUILT FROM, not
   * the room's roster: somebody who left before submitting never had a chance
   * at the word, and counting them would make "everyone" unreachable for the
   * rest of the round. It is the same list the winner is decided from.
   */
  const playing = list.length;
  const shared = [...finders.entries()].filter(([, uids]) => uids.length > 1);
  shared.sort((a, b) => {
    const everyoneA = a[1].length === playing;
    const everyoneB = b[1].length === playing;
    if (everyoneA !== everyoneB) return everyoneA ? -1 : 1;
    return a[0].length - b[0].length || a[0].localeCompare(b[0]);
  });
  for (const [word, uids] of shared) {
    steps.push({
      kind: 'shared',
      word,
      points: scoreForWord(word),
      finders: [...uids].sort(),
      everyone: uids.length === playing,
    });
  }

  const scored = list.map(e => ({ uid: e.uid, score: scoreEntry(e) }));
  const byUid = new Map(scored.map(s => [s.uid, s.score]));
  const order = [...list].sort((a, b) =>
    byUid.get(a.uid) - byUid.get(b.uid) || a.uid.localeCompare(b.uid));

  for (const e of order) {
    const unique = cleanWords(e.words)
      .filter(w => finders.get(w).length === 1)
      .map(w => ({ word: w, points: scoreForWord(w) }));
    unique.sort((a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word));
    // A player with no unique words STILL GETS A STEP. Skipping them would
    // quietly drop somebody out of the reveal for the crime of finding only
    // what everyone else found, and the first thing they would think is that
    // the game lost their round.
    steps.push({
      kind: 'player',
      uid: e.uid,
      words: unique,
      points: unique.reduce((s, u) => s + u.points, 0),
    });
  }

  const best = Math.max(0, ...scored.map(s => s.score));
  const tied = scored.filter(s => s.score === best).map(s => s.uid).sort();
  steps.push({ kind: 'winner', uid: tied[0] ?? null, score: best, tied });

  return steps;
}

/**
 * Final standings, highest first.
 *
 * Separate from the reveal because the screen needs both at once: the reveal
 * plays, and the table underneath it is what people read afterwards.
 */
export function standings(entries) {
  /**
   * WHO ELSE FOUND IT, computed once across the whole room rather than per
   * player. A word is "unique" only relative to everybody else's list, so this
   * cannot be worked out inside the map below — the same reason buildReveal
   * takes the finders map before it walks the players.
   */
  const finders = wordFinders((entries || []).filter(e => e && e.uid));
  return (entries || [])
    .filter(e => e && e.uid)
    .map(e => ({
      uid: e.uid,
      name: e.name || 'Player',
      score: scoreEntry(e),
      words: cleanWords(e.words).length,
      /**
       * ── THE WHOLE LIST, NOT JUST THE COUNT ────────────────────────────────
       *
       * `words` stays a COUNT because that is what it has always been and the
       * row prints it; `list` is the words themselves, for the expandable row
       * on the final table.
       *
       * Without this nobody could ever see their own round. The reveal shows
       * shared words attributed to everyone who found them, then each player's
       * UNIQUE words — so a word you found that one other person also found
       * appears in the shared phase and never in yours, and the final table had
       * only a score. Reported as "only the host got to see all of the words
       * that they got", and asked for directly as "make it so that we are able
       * to expand the list of the person to see the words they got just like in
       * daily word hunt".
       *
       * Longest first, which is the order daily Word Hunt lists a round in and
       * also the order that puts the words worth bragging about at the top.
       */
      list: cleanWords(e.words)
        .map(w => ({
          word: w,
          points: scoreForWord(w),
          // Painted purple in the expandable row, the same mark the daily
          // leaderboard puts on a word nobody else found. Asked for as "label
          // the unique words with the purple in the drop down like how it is in
          // the leaderboard" — and it is the more interesting half of the list,
          // because a long word four people also found is worth less bragging
          // about than a short one only you saw.
          unique: (finders.get(w) || []).length === 1,
        }))
        .sort((a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word)),
    }))
    .sort((a, b) => b.score - a.score || a.uid.localeCompare(b.uid));
}

/**
 * Has everybody in the room pressed Ready?
 *
 * ── WHY A ROOM NEEDS THIS AT ALL ────────────────────────────────────────────
 *
 * The first version had the host alone decide when the next round started, and
 * that quietly made the reveal the host's to end. Tapping Play again wipes the
 * entries and moves the room to the lobby, so everybody else's reveal vanished
 * mid-sentence — while the host, who had just watched the whole thing before
 * deciding to tap, had seen all of it. One player controlling how long five
 * other people get to read something is the bug, not the wiping.
 *
 * A missing `ready` map means nobody has readied — a room created before this
 * existed reads as "everyone still deciding", which is the safe way round: it
 * waits rather than starting a round under someone.
 */
/**
 * The entries that belong to the round on screen.
 *
 * ── WHY A ROUND FILTER, WHEN THE OLD ENTRIES ARE DELETED ANYWAY ─────────────
 *
 * They are — but no longer BEFORE the next round can start. "Play again" used
 * to send the room back to the lobby, and the lobby was where the previous
 * entries were cleared before beginRound moved on; that made everybody ready
 * up twice per extra round, once on the reveal and once in a lobby they had
 * no reason to be in. Now Play again deals the round straight from the reveal
 * and the deletion follows the phase change, so there is a moment — short,
 * but real on a slow connection — where the loading barrier is up and last
 * round's documents still exist. Read unfiltered, one of those would count as
 * a `done` submission for a player who has not started, and the host's reveal
 * gate would open on it.
 *
 * So every reader of `entries` goes through this. An entry with no round at
 * all is kept only when the room has none either: the pre-round-number shape,
 * which no live room has any more, and a stale entry must never pass.
 */
export function entriesForRound(entries, round) {
  return (entries || []).filter(e => e && e.uid && (e.round ?? null) === (round ?? null));
}

export function allReady(players, ready) {
  const list = players || [];
  if (!list.length) return false;
  return list.every(p => (ready || {})[p.uid] === true);
}

/**
 * Is the room ready to reveal?
 *
 * Everybody has submitted, OR the grace window since the round ended has run
 * out. The grace exists because a phone that locks, loses signal or gets a
 * call mid-round would otherwise hold five other people on a spinner forever —
 * and the round is over regardless of whether their words arrive, so the only
 * question is how long to wait before saying so.
 */
export function readyToReveal({ players, entries, endedAt, now }) {
  const submitted = new Set((entries || []).filter(e => e?.done).map(e => e.uid));
  const everyone = (players || []).every(p => submitted.has(p.uid));
  if (everyone) return true;
  return endedAt != null && now - endedAt >= SUBMIT_GRACE_MS;
}

/**
 * ── ONE REVEAL, ON EVERY PHONE, AT THE SAME TIME ────────────────────────────
 *
 * Reported as "on some people's screens it will show them the words and other
 * times it will just skip to the end and then go back through the words. I
 * want it to be relived all at the same time for everyone."
 *
 * The reveal used to be six private slideshows. Each phone kept its own step
 * counter, advanced by its own setTimeout, over a step list it rebuilt from
 * whatever entries had reached it so far. So a phone whose entries were still
 * arriving built a SHORT list, ran off the end of it ("skipped to the end"),
 * and then, when the missing entries landed and the list grew, found its
 * counter pointing into the middle ("went back through the words"). And no two
 * phones were ever on the same step, because no two timers started together.
 *
 * Now the room document carries the step. The host - who already decides when
 * the reveal starts - writes `revealStep` as its timer ticks, and every phone,
 * the host included, renders whatever step the room says. Latency is the only
 * drift, and it is the same latency the chat has. Two more fields make the
 * list the same everywhere: `revealUids` names whose entries the reveal is
 * built from, so a phone that has not yet received one of them says
 * "tallying" instead of building a different list, and nobody's counter can
 * point past a list that is still growing.
 */

/** The entries the reveal is built from: the ones the host named when it
 *  started. A room from before this field existed names nobody, and then
 *  every entry counts, as it did. */
export function revealEntries(entries, revealUids) {
  if (!Array.isArray(revealUids) || revealUids.length === 0) return entries || [];
  const named = new Set(revealUids);
  return (entries || []).filter(e => named.has(e?.uid));
}

/**
 * Has this phone received every entry the reveal is built from? Until it
 * has, the list it would build is a different list from everybody else's.
 *
 * ── A NAMED PLAYER WHO HAS LEFT IS NOT WAITED FOR ────────────────────────────
 *
 * Reported as "at times it doesn't cycle through the words that everyone
 * got" and "it stays in this random state" - a screen saying TALLYING UP THE
 * WORDS over a Final table with one name in it. The host names the entries
 * when the reveal starts; a player who then taps Leave has their entry
 * DELETED (leaveRoom), so every remaining phone was missing a named entry
 * that would never come back, said "tallying" for ever, never built a step
 * list, and - the host included - never advanced. `players` is the room's
 * current list; a named uid that is no longer in it is dropped from the wait.
 * Rooms that pass no player list wait on every name, as before.
 */
export function revealReady({ revealUids, entries, players }) {
  if (!Array.isArray(revealUids) || revealUids.length === 0) return true;
  const have = new Set((entries || []).map(e => e?.uid));
  const still = Array.isArray(players) ? new Set(players.map(p => p?.uid)) : null;
  return revealUids.every(uid => have.has(uid) || (still && !still.has(uid)));
}

/**
 * How long a phone will say "tallying" before it builds the reveal from the
 * entries it has. The wait exists for a named entry that is still on the
 * wire; an entry that has not arrived in this long is not coming, and a
 * reveal built from five of six players beats a screen that never moves.
 */
export const TALLY_GRACE_MS = 8000;

/**
 * Did I beat a real person this round? For the `humanWins` challenge, which
 * a Word Hunt room could not finish because nothing in the mode reported it.
 *
 * STRICTLY highest, and somebody else has to have been there: a tie is not
 * beating anybody, and a room of one is not a versus win however it is
 * scored. `table` is standings() output, highest first, and it carries only
 * players who submitted an entry - so a round nobody else finished cannot
 * pay out either.
 */
export function friendsRoundWin(table, uid) {
  const rows = table || [];
  if (rows.length < 2 || !uid) return false;
  return rows[0].uid === uid && rows[0].score > rows[1].score;
}

/**
 * Who actually won the round — from the FULL standings, not from the list the
 * reveal was built from.
 *
 * ── THE TWO HALVES OF ONE SCREEN DISAGREED ──────────────────────────────────
 *
 * "It will think that the host is playing like solo when it is tallying it up.
 * Because I obviously lost but it shows I won." The reveal ended on a winner
 * card naming the host with 2,000 points, above a final table that had the
 * other player first on 2,500.
 *
 * Both were reading what they were given. The winner card is the last step of
 * buildReveal, which is built from `revealUids` — the entries the host had
 * when it opened the reveal — and the host gives up waiting SUBMIT_GRACE_MS
 * after its OWN buzzer. Every phone's ninety seconds runs from its own go
 * signal, and a round dealt from the reveal (round two onwards) starts phones
 * further apart than one dealt from the lobby, so a phone a few seconds behind
 * had its entry excluded from the reveal and the host was alone in it: a room
 * of one, in which the host always wins. The final table underneath reads
 * every entry for the round, so the late one was right there in it.
 *
 * The verdict now comes from the table. A late entry is adopted into the
 * reveal as well while nothing has been shown yet (lateRevealUids), but that
 * window is finite and this is what makes the card honest whether or not it
 * lands in time.
 */
export function roundWinners(table) {
  const rows = table || [];
  if (!rows.length) return { uids: [], score: 0 };
  // standings() is highest first, so the top row's score is the one to match.
  const score = rows[0].score;
  return { uids: rows.filter(r => r.score === score).map(r => r.uid).sort(), score };
}

/**
 * Entries for this round that the reveal was not built from.
 *
 * A phone whose round ended after the host stopped waiting still writes its
 * entry, and `revealUids` does not name it — so it is missing from the steps,
 * from the shared-word attributions and from the winner card. The host adopts
 * it, but ONLY while the reveal is still on its first step: growing the step
 * list after that moves every phone's counter under it, which is the
 * "it will skip to the end and then go back through the words" fault the room
 * step counter exists to prevent. The first step is already held for phones
 * still arriving (revealHold), so there is a real window and nothing has been
 * seen inside it.
 *
 * A room that names nobody counts every entry already (revealEntries), so
 * there is nothing to adopt.
 */
export function lateRevealUids(entries, revealUids) {
  if (!Array.isArray(revealUids) || revealUids.length === 0) return [];
  const named = new Set(revealUids);
  return (entries || [])
    .filter(e => e?.uid && e.done && !named.has(e.uid))
    .map(e => e.uid);
}

/**
 * Tour-style ranks for the final table, the same rule the daily leaderboard
 * uses: equal scores share the better rank and show as T1, T2, and the next
 * distinct score takes the position after the tie. The table numbered rows
 * by position, so two players on 2000 read as 1 and 2 - "if there is a tie
 * it doesn't do ties like T1/T2". `table` is highest first (standings).
 */
export function tieRanks(table) {
  const ranks = (table || []).map((r, i) => (i > 0 && r.score === table[i - 1].score ? null : i + 1));
  for (let i = 1; i < ranks.length; i++) if (ranks[i] === null) ranks[i] = ranks[i - 1];
  const counts = ranks.reduce((m, r) => { m[r] = (m[r] ?? 0) + 1; return m; }, {});
  return ranks.map(r => (counts[r] > 1 ? `T${r}` : String(r)));
}

/** The step to show: the room's, clamped to the list this phone has. */
export function revealIndex({ revealStep, stepsLength }) {
  if (!stepsLength) return 0;
  const i = Number.isFinite(revealStep) ? revealStep : 0;
  return Math.max(0, Math.min(i, stepsLength - 1));
}

/**
 * ── THE REVEAL WAITS FOR EVERYONE TO ARRIVE, THE WAY THE ROUND DOES ─────────
 *
 * Reported as "multiple times when playing with friends, when showing the
 * words, it just won't show the words at times and will skip right to the
 * end". The step is the room's and the host's timer writes it - which fixed
 * six private slideshows - but the timer started the instant the HOST's own
 * screen reached the reveal. Every phone's 90 seconds runs from its own go
 * signal, so a phone whose board loaded a few seconds late, or whose app was
 * in the background, reaches the reveal a few seconds after the host does.
 * Two shared words and two players is under seven seconds of steps. Such a
 * phone's first snapshot of the reveal already said "step 5", and it drew
 * the Final table with no words before it. Nothing was lost; it was shown
 * to a screen that was not there yet.
 *
 * So the reveal gets the barrier the round start has: each phone writes
 * `revealSeen.{uid}` when it reaches the reveal, and the host holds the first
 * step until everybody who LOADED this round has - `loaded` is the roster of
 * this round, and a leaver mid-round deletes their key, so they are not
 * waited for. REVEAL_HOLD_MS bounds the wait, for a phone that is never
 * coming, and matches the tally grace: one figure for "how long a room waits
 * on one phone". `hold` is how much longer to wait; `missing` is who for, so
 * the screen can say so instead of looking stuck.
 */
export const REVEAL_HOLD_MS = 8000;

/** Who loaded this round and has not yet reached the reveal. */
export function revealMissing({ players, loaded, revealSeen }) {
  return (players || [])
    .filter(p => p?.uid && (!loaded || loaded[p.uid] === true))
    .map(p => p.uid)
    .filter(uid => revealSeen?.[uid] !== true);
}

/**
 * ── AND IT HOLDS FOR A LATE ENTRY THAT HAS NOT BEEN ADOPTED YET ─────────────
 *
 * The host adopts a straggler's entry (lateRevealUids / adoptRevealEntries),
 * but only while the reveal is on step 0 — and whether it got the chance was a
 * COIN TOSS. A phone that finished after the host stopped waiting sends two
 * writes at almost the same moment: its entry, and its `revealSeen`. If
 * revealSeen landed first the hold lifted, the host advanced to step 1, and
 * the entry arriving a beat later was never adopted. If the entry landed
 * first, everything worked.
 *
 * Reported as "on one person's screen it will go through them and on another
 * it will say tallying with words, but then it will jump to the end only
 * showing as if that person played by themselves and not with another
 * person" — which is what losing that toss looks like from the straggler's
 * chair: the reveal is built from the host's entry alone, so the host appears
 * to have played solo and to have won, and the straggler's words are nowhere.
 * It is the same fault the adopt was written for, still reachable through the
 * ordering it never pinned down.
 *
 * So an un-adopted late entry holds step 0 exactly as a phone that has not
 * arrived does — same clock, same bound, so a write that never lands cannot
 * hang the room past REVEAL_HOLD_MS either. `late` is the uids from
 * lateRevealUids; the caller already has them for the adopt itself.
 */
export function revealHold({ players, loaded, revealSeen, endedAt, now, late }) {
  const missing = revealMissing({ players, loaded, revealSeen });
  if (!missing.length && !(late || []).length) return { hold: 0, missing };
  // No clock to bound the wait on is a reason not to wait, not to wait forever.
  if (endedAt == null) return { hold: 0, missing };
  return { hold: Math.max(0, endedAt + REVEAL_HOLD_MS - now), missing };
}

/**
 * How long is left on the reveal's current step, given a deadline that may
 * already be running.
 *
 * ── THE BUG THIS EXISTS FOR ─────────────────────────────────────────────────
 *
 * Reported as "when a game ends it will end for the host quickly but it won't
 * end for the others that joined. So the host will see the final score WAY
 * before the others."
 *
 * The reveal is a sequence of steps, each held on screen for a fixed time by a
 * setTimeout, and the effect that owns that timeout depends on the steps array.
 * That array is rebuilt from `entries` — a fresh array on every Firestore
 * snapshot — so every entry that arrives is a new identity, which re-runs the
 * effect, which CLEARS THE PENDING TIMEOUT and starts a new one from full.
 *
 * On the host that costs nothing: their own entry is already local and the rest
 * have usually landed before the reveal starts, so the array settles and the
 * steps march. On a phone that joined, entries keep arriving after the reveal
 * opens — six players is six writes plus cache echoes — and each one restarts
 * the step it is part-way through. The reveal crawls or stalls while the host's
 * has finished. The host is not fast; everybody else is being reset.
 *
 * The cure is to hold the step's END TIME rather than its duration. A re-render
 * then resumes the remaining wait instead of restarting it.
 *
 * @param {object} o
 *   deadline  the ms timestamp this step should end at, or 0/null if not started
 *   ms        how long this kind of step runs for
 *   now       Date.now()
 * @returns {{ deadline: number, wait: number }}
 */
export function stepWait({ deadline, ms, now }) {
  // A deadline in the past is finished, not overdue by hours — a phone that was
  // asleep through a reveal should move on, not sit on a negative timer.
  const live = deadline && deadline > now ? deadline : now + ms;
  return { deadline: live, wait: Math.max(0, live - now) };
}


/**
 * ── HOW MANY ROUNDS EACH PLAYER HAS WON THIS SESSION ───────────────────────
 *
 * "I think it would be cool if it showed a record of how many they have won
 * during that session of word hunt."
 *
 * A room plays rounds back to back and keeps NOTHING between them: the entries
 * for a round are deleted when the next one starts (see nextRound), so by
 * round nine there is no trace of who won rounds one to eight. The tally
 * therefore has to be accumulated as it goes, and it lives on the room
 * document because that is the only thing in this mode that outlives a round.
 *
 * ── EVERY TIED PLAYER GETS THE WIN ─────────────────────────────────────────
 *
 * roundWinners returns every uid on the top score, and all of them are counted.
 * The alternative is deciding a tiebreak nobody asked for, in a mode whose
 * final table already shows ties as T1/T1 rather than picking one.
 *
 * ── AND WHO WRITES IT ──────────────────────────────────────────────────────
 *
 * The host, once per round, guarded by `winsThrough`. That watermark is the
 * whole of the correctness here: the host's screen re-renders on every
 * snapshot of a live room, so without it the same round would be counted again
 * on each one. It is compared against the round it is counting rather than
 * simply bumped, so a second attempt at the same round is a no-op rather than
 * a double count.
 *
 * Returns null when there is nothing to write, which is the common case.
 */
export function tallyWins(prevWins, winnerUids, round, winsThrough) {
  const alreadyCounted = Number(winsThrough) || 0;
  const r = Number(round) || 0;
  if (!r || alreadyCounted >= r) return null;
  const uids = (winnerUids || []).filter(Boolean);
  // A round nobody played has no winner, and must still move the watermark or
  // the host retries it on every snapshot for as long as the reveal is open.
  const wins = { ...(prevWins || {}) };
  for (const uid of uids) wins[uid] = (Number(wins[uid]) || 0) + 1;
  return { wins, winsThrough: r };
}

/** This player's session wins, for the row on the final table. */
export const winsFor = (wins, uid) => Number(wins?.[uid]) || 0;
