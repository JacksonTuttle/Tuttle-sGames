/**
 * easterEggPrize.js — who gets what for finding the easter egg.
 *
 * ── WHAT THIS DECIDES ───────────────────────────────────────────────────────
 *
 * "Once one person finds the Easter egg (not an admin) make it so that the
 * prize drops to only 25k, a one time claim. And make it so that it shows
 * like Person1 found it first. Also increase it to 25 billion. Also make it
 * so that an admin is able to claim it over and over again."
 *
 * So there are three questions and they are all answered here:
 *
 *   1. Has anybody taken the crown yet? If not, this claim is worth
 *      150,000,000 and takes it. If so, it is worth 25,000.
 *   2. Is this account allowed to claim at all? Once ever, except for an
 *      admin, who may run the sequence as often as they like.
 *   3. Who holds the crown, so the prize modal can say so?
 *
 * ── IT IS A PURE FUNCTION ON PURPOSE ────────────────────────────────────────
 *
 * Same call slotsJackpotRoll.js made, for the same reason. The decision that
 * REPLACES a Firestore rule has to be pinned at least as well as the rule was,
 * and a decision with Firestore in it can only be tested against an emulator —
 * which is where the grand jackpot's `randomInt` range bug lived for a day,
 * because nothing could reach it. Everything below is arithmetic on three
 * plain objects, so easterEggPrize.test.js can walk every branch of a
 * hundred-and-fifty-million-coin payout without one.
 *
 * index.js does the reads and the writes, and nothing else.
 *
 * ── AN ADMIN NEVER TAKES THE CROWN ──────────────────────────────────────────
 *
 * "(not an admin)" is load-bearing and it is the whole reason `admin` is a
 * parameter rather than something this could infer. The owner tests the egg by
 * doing the eighteen taps, repeatedly — which is exactly what the repeat-claim
 * rule is for — and if any of those runs took the crown, the first real player
 * to find it would get 25,000 and a banner naming the person who built it.
 */

/**
 * What the FIRST non-admin finder is paid. One account, once, ever.
 *
 * IT WAS 25,000,000,000 AND IS NOW 150,000,000, on request. Worth recording
 * what that changes, because the old figure had an argument attached to it and
 * the argument does not survive the cut:
 *
 * At twenty-five billion the egg was three orders of magnitude past anything
 * else in the game, and everything about how it is paid was built for that —
 * the server owning the decision, the once-ever bound, the crown. At
 * 150,000,000 it is merely LARGE: six times the grand slots jackpot, a hundred
 * and fifty times the daily gambling cap, and actually below what a maxed
 * turtle's grand rescue can bring home. None of the machinery is wrong at the
 * new figure, but none of it is load-bearing in the same way either, so do not
 * read the comments below as saying this is still the biggest thing anybody
 * can win. It is not.
 */
export const EGG_PRIZE = 150000000;

/**
 * What everybody after them is paid.
 *
 * A six-thousandth of the first prize — it was a millionth when the first
 * prize was twenty-five billion — and the GAP is what matters rather than the
 * ratio: the egg stops
 * being a jackpot the moment it stops being a secret. 25,000 is still a real
 * sum — it is a day's play at the non-casino cap — so finding it late is
 * worth doing, and it is small enough that the taps leaking to the whole
 * family costs nothing.
 */
export const EGG_LATE_PRIZE = 25000;

/**
 * Work out what a claim is worth, if anything.
 *
 * `user`  the claimant's user document, or null if there isn't one
 * `first` the stored crown ({ uid, name }), or null if nobody holds it
 * `admin` whether the CALLER's verified token is an admin's
 * `firstLiveName` the crown holder's current displayName, if it was read
 *
 * Returns, in every case:
 *   paid         whether coins move
 *   reason       'guest' | 'already' when they do not
 *   amount       how many, when they do
 *   youAreFirst  whether THIS claim takes the crown
 *   firstName    who holds it, for the modal, or null if nobody does
 *   recordFirst  whether the caller must write the crown document
 */
export function planEggClaim({ user, first, admin = false, firstLiveName = '' }) {
  // Guests hold no balance — their documents carry no coins and the app
  // refuses them every other faucet. Paying one twenty-five billion would
  // create a balance on an account that is thrown away when the tab closes.
  if (!user || user.guest === true) return { paid: false, reason: 'guest' };

  const taken = !!(first && first.uid);
  // The live name wins where there is one: the crown is permanent and people
  // rename themselves, and a banner that still calls somebody by the name
  // they had in November is a banner that looks broken. The stored name is
  // the fallback for an account that has since been deleted.
  const firstName = taken
    ? (String(firstLiveName || first.name || 'Someone').slice(0, 40))
    : null;

  // ALREADY FOUND IS NOT AN ERROR. The taps keep working after the prize has
  // been paid — somebody showing a friend how to do it runs the whole
  // sequence again — and throwing here would file a crash report every time.
  //
  // An admin skips this, which is the repeat claim. It adds no power they did
  // not have: the admin grant button on Settings already writes any number
  // they like to any balance. What it adds is being able to TEST the thing by
  // playing it, which is the only way the shop-sections bug was ever found.
  if (user.eggFoundAt && !admin) {
    return { paid: false, reason: 'already', firstName };
  }

  const youAreFirst = !taken && !admin;
  return {
    paid: true,
    amount: taken ? EGG_LATE_PRIZE : EGG_PRIZE,
    youAreFirst,
    firstName,
    recordFirst: youAreFirst,
  };
}
