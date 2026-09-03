/**
 * loginBoxes.js — a thank-you box for turning up.
 *
 * "Can we add a once a week Mythic Box for free? For like a thank you for
 * playing. It doesn't have to be 7 days in a row, just when you have logged on
 * 7 times (7 different days) then you get a mythic box. Then it resets and goes
 * again." And later: "after 21 days logged you get one eternal box. Same rules
 * apply, after you claim one it resets that one and you get the opportunity to
 * open another one later."
 *
 * ── DAYS, NOT A STREAK ──────────────────────────────────────────────────────
 *
 * The distinction was asked for explicitly and it is the whole design. A
 * streak punishes a missed day by taking back everything, which is exactly the
 * shape a "thank you for playing" must not have — the player who most needs
 * the thank-you is the one who missed Tuesday. This counts days, forever, and
 * nothing ever takes one away.
 *
 * ── THE TWO LADDERS ARE INDEPENDENT ─────────────────────────────────────────
 *
 * Each ladder keeps its own watermark, so claiming the mythic box at day 7 does
 * not touch progress toward the eternal one at 21. A player at day 21 has
 * earned three mythic boxes AND the eternal, and gets all four.
 *
 * ── AND A CLAIM ADVANCES THE WATERMARK BY THE LADDER'S LENGTH ───────────────
 *
 * Not "reset to today". A player who does not open the app for a fortnight and
 * comes back on day 15 has earned two mythic boxes, and advancing by 7 each
 * time hands them both over. Resetting the watermark to their current day count
 * would silently eat the second one — which is a strange way to thank somebody
 * for coming back.
 */

/**
 * The ladders, in the order they are shown.
 *
 * `every` is how many logged days one box costs. The box ids are the real
 * tiers from lootBox.js; nothing here invents a box.
 */
export const LOGIN_LADDERS = [
  { boxId: 'loot_mythic', every: 7, label: 'Mythic Loot Box', icon: '🔮', through: 'mythicDaysThrough' },
  { boxId: 'loot_eternal', every: 21, label: 'Eternal Loot Box', icon: '⚡', through: 'eternalDaysThrough' },
];

/** Every user field this feature owns. The rules pin the same list. */
export const LOGIN_BOX_FIELDS = [
  'lifeDays', 'lifeDayAt', 'lifeDayKey', 'mythicDaysThrough', 'eternalDaysThrough',
];

/**
 * Has today already been counted?
 *
 * ── ONE CALENDAR DAY, WHICH IS WHAT WAS ASKED FOR ───────────────────────────
 *
 * "If you log on 100+ times a day in one day, it should only count as 1 log on."
 *
 * The 20-hour cooldown below is the SERVER's approximation of that, and it has
 * to be an approximation because a Firestore rule cannot format a Central-time
 * date — it can only compare its own commit time against the last one. For an
 * ordinary player the two agree: 20 hours after any morning is the following
 * day, so a second credit inside one calendar day is impossible.
 *
 * IT DID NOT AGREE FOR THE OWNER, and that is the bug this function exists for.
 * users/{uid} CARRIED `allow write: if isAdminEmail()`, an unconditional bypass
 * that every admin write took before any validator ran — so the cooldown never
 * applied to the one account that reported this. Seven opens, seven days, a
 * Mythic box. Measured against the emulator: an ordinary player is on 1 day
 * after three opens, the admin was on 7 after seven.
 *
 * THE BYPASS IS NARROWED NOW rather than removed — it is still how every other
 * admin tool works, so it carves out only writes touching `lifeDayAt`, which a
 * login-day credit is the sole writer of. That was the fix that finally held,
 * after five that did not.
 *
 * The day is still pinned HERE, and not merely as a second guard: a rule can
 * compare two commit times but cannot format a Central-time date, so "the same
 * calendar day" is a promise only this code can keep exactly.
 *
 * `todayKey` is passed in rather than read, so this file stays free of the
 * timezone helper — it is a static import on the home screen and the entry
 * chunk has no room to spare.
 */
export function dayAlreadyCounted(user, todayKey) {
  const key = user?.lifeDayKey;
  return !!key && !!todayKey && key === todayKey;
}

/**
 * The gap a credited day must clear, in hours.
 *
 * ── WHY A COOLDOWN AND NOT A DATE ───────────────────────────────────────────
 *
 * A date string is chosen by the client, and this app's security posture is
 * that a check the app performs is advice while a rule is a control. The rule
 * cannot format a date in Central time, but it CAN compare its own commit time
 * against the previous one — request.time is unforgeable in a way a string
 * never is. So "a different day" is enforced as "long enough since the last
 * one", which is the same trick isValidStreakUpdate uses to stop wins being
 * farmed.
 *
 * TWENTY, NOT TWENTY-FOUR, and the difference is deliberate. At 24 a player who
 * opens the app at 8pm on Monday earns nothing at 7pm on Tuesday, which is a
 * real day of playing that the counter denies — and being told "not yet" for
 * turning up is the opposite of a thank-you. At 20 the earliest possible
 * credit drifts four hours earlier each time, so a player doing nothing but
 * farming this could earn roughly six days a week instead of five. For a free
 * cosmetic box that is a rounding error; for the coin ladder next door it would
 * not be, which is why that one is bounded differently.
 */
export const DAY_GAP_HOURS = 20;

/**
 * Has enough time passed since the last credited day?
 *
 * `daysSoFar` is the player's `lifeDays`, and it is here to tell two states
 * apart that both arrive as a missing stamp.
 *
 * ── THE BUG THIS ARGUMENT EXISTS FOR ────────────────────────────────────────
 *
 * Reported as: "you can just keep logging on and off the app over and over and
 * that will change the mythic box and eternal box."
 *
 * `lifeDayAt` is written with serverTimestamp(), and a server timestamp reads
 * back as NULL on the writing client until the server confirms it. So a
 * document that had been credited moments ago looked exactly like one that had
 * never been credited at all — `!lastAtMs` was true, this said the first day
 * was free, and the app sent another credit.
 *
 * The server refused every one of them; the 20-hour rule in
 * isValidLoginDay held, and no day was ever really added. But the Firestore SDK
 * applies a write to its local cache IMMEDIATELY, so the snapshot fired with
 * lifeDays + 1, the progress bar moved, and the box came closer — and then
 * quietly went back when the rejection arrived. Everything the player saw said
 * the counter was climbing.
 *
 * So: a missing stamp means "first day free" ONLY when the player has no days
 * yet. With days on the clock and no stamp, the stamp is in flight and the
 * honest answer is "not yet".
 */
export function dayIsDue(lastAtMs, nowMs, daysSoFar = 0) {
  if (!lastAtMs) return !(Number(daysSoFar) > 0);
  return nowMs - lastAtMs >= DAY_GAP_HOURS * 3600 * 1000;
}

/**
 * How many boxes of each ladder are owed, and how far off the next one is.
 *
 * Pure over the user document, so the panel and the claim agree by construction
 * rather than by two people remembering the same arithmetic.
 */
export function loginBoxProgress(user) {
  const days = Math.max(0, Math.floor(Number(user?.lifeDays) || 0));
  return LOGIN_LADDERS.map((l) => {
    const through = Math.max(0, Math.floor(Number(user?.[l.through]) || 0));
    // A watermark ahead of the day count would make `earned` negative and the
    // bar run backwards. It cannot happen through the rules, but a clamp here
    // is cheaper than a panel that renders -2.
    const banked = Math.max(0, days - through);
    const owed = Math.floor(banked / l.every);
    const into = banked - owed * l.every;
    return {
      ...l,
      days,
      owed,
      // How far through the CURRENT box, once anything owed is taken out.
      into: owed > 0 ? l.every : into,
      toGo: owed > 0 ? 0 : l.every - into,
      ready: owed > 0,
    };
  });
}

/** The next claim to offer, or null. Ladders are offered in order. */
export function nextLoginBoxClaim(user) {
  return loginBoxProgress(user).find(p => p.ready) || null;
}

/**
 * The document changes that claim one box.
 *
 * Returned rather than written so the shape can be asserted without a database,
 * and so the store and the rules test are reading the same description of what
 * a claim IS.
 */
export function claimWrite(ladder, user) {
  const through = Math.max(0, Math.floor(Number(user?.[ladder.through]) || 0));
  return {
    [ladder.through]: through + ladder.every,
    boxId: ladder.boxId,
  };
}
