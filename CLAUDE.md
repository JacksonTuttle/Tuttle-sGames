# TuttlesGames — how to work in this repo

A React + Vite + Firebase app of small games, played almost entirely on
phones, by a family. Live at **tuttlesgames.com** (GitHub Pages).

---

## The standing rules

1. **Every change goes all the way live.** Full suite → lint → bump the version
   in `package.json` → commit → push `main` → `npm run deploy` → verify on
   `gh-pages` → notify. `scripts/ship.mjs` does all of it; use it.
2. **Notify on every deploy** (`PushNotification`). The owner is on a phone and
   is not watching the terminal.
3. **The repo is private.** The agent proxy returns 403 for tuttlesgames.com,
   so *never* verify a deploy by fetching the site. Verify against what is
   committed to the `gh-pages` branch — see `scripts/ship.mjs`.
4. **Only admins give out coins.** Never add a path that mints coins to a
   normal user.
5. **Fix an error from the log, mark it resolved.** The panel in Settings shows
   every fault as Resolved or Unresolved, and a log full of things fixed weeks
   ago is one nobody reads. A session has no Firebase credentials, so it cannot
   write that directly — dispatch `error-triage.yml` with `mode: resolve` and
   part of the message, which runs on a runner that does have them. A manual
   dispatch works even while `ERROR_TRIAGE_ENABLED` is off.

   Marking something resolved is not a promise. `resolvedThrough` is a
   watermark, so any new report of the same fault reopens it by itself and the
   row says "came back" — which is why marking too early corrects itself instead
   of becoming a lie that sticks.

## Version numbers

`major.minor.patch.build`. Bump the **patch** for a fix, the **minor** for a
feature, and never ship without bumping — the app shows its version and the
owner uses it to know whether a change landed on their phone.

---

## Two deploys, and they are not the same one

```
npm run deploy      # builds and publishes to gh-pages — the SITE
```

**`npm run deploy` does not touch Firebase.** Firestore rules ship through
`.github/workflows/deploy-firestore-rules.yml`, which is path-filtered on
`firestore.rules`. If a change touches the rules, **wait for that workflow to
go green before deploying the site** — otherwise the app goes live asking for
permissions the database has not been told to grant.

---

## The verification standard

This repo's recurring bug is **"the model was right and the pixels were not"**,
and its recurring test failure is **a test that passes with the fix removed**.
Both have a required answer.

### Sabotage every fix

Before shipping, break the fix in the most plausible way and confirm the *right
test* fails — not that *a* test fails. If nothing fails, the test is decoration.
This has caught real holes on most changes in this repo.

```bash
cp src/x.js /tmp/x.bak && <break it> && npx vitest run <test> ; cp /tmp/x.bak src/x.js
```

### Watch for vacuous tests

Real examples from this repo, all of which passed while the fix was deliberately
broken:

- A heading assertion satisfied by the row *below* it matching the same text.
- "The sprite changes with tier" — satisfied by a `tier` class in the markup
  rather than by any shape changing. **Delete the incidental difference rather
  than working around it in the test.**
- "The troop is still recognisable" — checked the colour was *present in the
  markup*, which is true even when painted over. Had to measure coverage.
- "The tower holds its bearing" — killed every troop first, which ends the raid,
  so the code under test never ran.
- A layout test aimed at a branch only reachable if a session is left open
  across a tournament boundary. **Deleted it and documented why** rather than
  leaving a passing test that proves nothing.

### Prove the phone did not change

**Mobile is in a good spot and must stay there.** Every desktop change edits a
stylesheet the phone also loads, so "the phone is untouched" is a claim that
needs a picture, not an argument.

```bash
node scripts/phone-diff.mjs origin/main        # every screen, ~20 min
node scripts/phone-diff.mjs origin/main settings friends   # a subset, ~4 min
```

It renders every screen at a REAL 390px viewport before and after and compares
the pixels. Two things make it trustworthy rather than noisy:

- **A real 390px.** Headless Chromium clamps a WINDOW to about 500px, so the
  app is rendered in a 390px iframe. Asking for a 390px window silently gives a
  tablet and reports a phone.
- **A noise floor.** Blackjack deals random cards, the slot reels spin and
  Friends prints a "last seen" time, so those screens differ every run whatever
  the code says. The current build is captured TWICE and each screen is
  compared against itself; a screen only counts as changed when it moves more
  than it moves on its own.

`browser-check.mjs` is not a substitute — it asks whether anything OVERFLOWS at
390px, and a screen can move, re-wrap or lose a border without overflowing
anything.

Expect one standing difference: the settings screen's last 14 rows are the
version number, which changes on every ship.

### Know what a change costs a phone

Nothing here could see the app getting slower. The suite is green whatever the
bundle weighs, lint has no opinion, and `browser-check.mjs` asks whether
anything overflows — not what it cost to get there. So the first load grew for
months on imports nobody decided to add:

- `golfTournament.js` named the daily-golf course catalogue as a **default
  argument**. Nothing ever took that default. Every phone downloaded ~180kB of
  hole data to look at the home screen.
- `DailyChallenges` is on the home screen and statically imported the loot-box
  opener, which imports the reward preview, which imports the turtle simulation
  and every piece of gear art in the game.

```bash
node scripts/perf-budget.mjs            # the gate — ship.mjs and CI both run it
node scripts/perf-budget.mjs --report   # what is in the entry chunk, biggest first
```

It builds its own copy with sourcemaps, so a failure names **the module** and
not just the number. The budget is a one-directional ratchet like the lint gate
— **lower `BUDGET_BYTES` when a build comes in under**, or the room just cleared
silently re-opens.

**One remaining static path is enough.** Deferring an import in one file does
nothing while another file still imports the same module eagerly; that cost a
round here, and the rebuild said so when reading the files would not have.

### Look at it in a real browser

jsdom has no layout engine. Anything about size, position, overflow, wrapping or
colour must be **screenshotted**, not reasoned about. `scripts/shot.mjs` renders
a component with the built CSS in headless Chromium.

Bugs found only this way: a base rendered as a 110px thumbnail, a swarm
collapsed into one smudge, kits floating above heads, destroyed buildings at 10%
opacity, a maxed army of identical gold blobs, an Upgrade button squashed into a
four-line column.

---

## Constraints that are not negotiable

- **Indexes are not deployed from this repo.** There is no
  `firestore.indexes.json` and the workflow ships rules only, so a composite
  index exists only if an admin created it **by hand in the Firebase console**.
  Several daily boards do use `where + orderBy` and rely on exactly that — see
  the "check the browser console for the create-index link" message in
  `DailyRacerGame.jsx`, which is what a missing one looks like.

  So the rule is not "never use `orderBy`". It is: **a new query that needs a
  composite index will fail at runtime until somebody makes it**, the failure
  is usually swallowed by a `catch` and renders as an empty board, and nothing
  in CI will tell you. Prefer a single equality filter and sort client-side —
  `golfTournamentStore.js` was rewritten to do that after this bit it once —
  and if you must add an indexed query, say so in the commit so the index gets
  made.
- **`users/{uid}` sits at Firestore's 1000-expression rule budget.** Adding a
  clause can break an unrelated one. Moving a branch does not help — the cost is
  the whole tree. Measure before adding.
- **Every coin faucet must call `logCoins`.** `coinLogCoverage.test.js` fails the
  build for a file that moves coins without saying so.
- **New files must be `git add`ed** before the suite passes — `repoIntegrity`
  checks imports against `git ls-files`, not against the disk.

---

## Security posture

Every control is a **Firestore rule**, never a check in the app, and the reason
is worth stating plainly: **the Firebase API key is not a secret.** It is in the
bundle by design. Anyone can lift the config, sign in with a real account, and
talk to the database from a twenty-line script with no browser involved. So a
check the app performs is advice; a rule is a control.

**App Check is wired up and switched off.** `src/utils/appCheck.js` has an empty
`SITE_KEY` and does nothing until one is pasted in. It adds the second question
in front of every rule — not "who are you" but "are you the real app" — which is
what stops the scripted case above. Three steps, in order, and the order matters:

1. Google Cloud console → reCAPTCHA Enterprise → create a **Website** key for
   `tuttlesgames.com` (plus `localhost` for dev), then Firebase console → App
   Check → register the web app for **reCAPTCHA Enterprise** with that site key.
   **Not** plain reCAPTCHA — the console marks it deprecated, and the two use
   different provider classes, so a key from the wrong flow fails at runtime and
   nowhere else.
2. Paste the site key into `SITE_KEY` (it is public, like the API key) and ship.
3. **Wait days**, watch the App Check metrics until verified traffic is
   essentially all of it, and only then turn on **enforcement** for Firestore and
   Functions. Enforcing early locks out real players — old phones, script
   blockers — and it locks out everybody at once.

   **ALL THREE STEPS ARE DONE. Cloud Firestore is ENFORCED** — switched on by
   the owner on 2026-09-13, from the Firestore row of the App Check page, and
   the app was confirmed working on a phone straight after. Do not walk anyone
   through these steps again.

   **What the numbers looked like on the day it was enforced**, seven days of
   traffic:

   | | Verified | Unverified |
   |---|---|---|
   | Cloud Firestore | 100% (149K of 149K) | 36 outdated clients, 1 invalid |
   | Authentication (preview) | 100% | 0% |

   And 14 hours after the key first shipped, for the record of how it climbed:
   Firestore 84% verified, Authentication 77%. The gap was STALE CACHED BUILDS —
   phones still running a bundle from before App Check existed, which send no
   token at all — and it closed on its own once phones were actually told to
   update (the update banner had been painted behind the app; fixed in
   2.82.1.0). The rule was "enforce at 99%+, and not before", and it was met.

   **What enforcement means for a bug report.** A phone on a build from before
   App Check sends no token and is now REFUSED by Firestore: the app looks
   empty and nothing saves. The fix is a reload, which picks up the current
   build. If a whole family reports it at once, the undo is **Unenforce** on
   the Cloud Firestore row of the App Check page, and it takes effect
   immediately.

   **Never enforce Authentication.** It is a preview API, and its failure mode
   is not a broken screen — it is nobody being able to sign in, with no way
   back for the person hitting it. It stays in Monitoring. Functions are not
   enforced either; nothing here calls one in a way that would need it.

**A block is a rule, not a filter.** `blocks/{me}_{them}` is written by the
blocker and readable by nobody else. `blockedEither` refuses a friend request,
a game invite or a DM between the pair in either direction, and game invites
require the recipient's friendship (they used to reach any uid). The client
only hides what the blocker SEES (room chat, the inbox). Unfriending alone
never closed a DM thread — message creation checked only the thread's uids —
which is why the block check is on the message, not the thread.

**Room chat carries a uid and a sentence, and nothing else.** Names and photos
are looked up from `users/{uid}`, which another player cannot write. The rules
`hasOnly` that shape, so a future client cannot quietly denormalise a name back
in. This is what stopped a message being posted under somebody else's name and
face — the most player-harmful hole this app has had, and not a coin exploit.

**Rooms: who may write what.** There is no server to judge a move, so the
room rules say WHO may write WHAT (`cardRoomWriteOk`, `raceRoomWriteOk`, the
Word Hunt update rule): the host anything; every other member only the shapes
a real client sends — own `ready`/`loaded`/`leftPlayers` entries, the roster
while `waiting`, the move when `gameState.currentPlayerUid` is them, own
`hands`/`setupFlips` entries during `setup`, `gameState.players` on
leave/return, and `status: 'cancelled'` for the last human out. A player not
on turn used to be able to rewrite the deck; that was "known and accepted"
until the site went public (2026-09-16). **When a client gains a new room
write, it needs a shape here or it will be refused silently** — the emulator
describe 'who may write a room' is where to add it. What remains accepted:
the host cheating their own game (needs a server), and griefing (a member may
cancel a room or mark another seat AI). Coins are not reachable through rooms
— every payout goes through a bounded validator on `users/{uid}`. Becoming
the host is closed since the 2026-09-14 sweep: `hostUid` may change only to
yourself and only when the current host's presence stamp is over 20 seconds
stale; presence stamps are self-only; a room is created under your own uid
and deleted only by its host. Word Hunt rooms have no handoff and keep their
host. The long-form notes for the rules live in `docs/firestore-rules-notes.md`,
because `firestore.rules` sits within a few KB of Firestore's 256 KiB cap and
`rulesetSize.test.js` holds a 4 KiB margin — when a comment there outgrows its
clause, file it in the notes and leave a pointer.

## Where the money is

Nothing client-side is trusted, and it does not need to be — every payout is
**bounded** rather than verified:

- Raids can only take from the defender's vault, and vaults cap.
- Placement prizes advance a **watermark on the player's own document**, so a
  prize is payable exactly once. The rules enforce that the watermark strictly
  advances.
- Generated (AI) opponents have a per-raid ceiling and a daily total.

When adding anything that pays, add a bound, not a check.

**One payout was too big to bound, so it moved off the client entirely: the
grand slots jackpot.** The pot climbs to 25,000,000 and the daily gambling
ledger caps a day at 1,000,000, so the grand tier could not sit under the one
bound that cannot be compounded past. It was bounded by a rate (one a day),
and a rate cannot tell a forged "five diamonds" from a real one — both are just
a browser writing the claim. So the `rollSlotsJackpot` Cloud Function draws it
now (`functions/lib/slotsJackpotRoll.js`, `slotsJackpotOdds.js`), paid for by a
stake the phone takes before the reels turn (`isValidSlotsBet`), at the exact
binomial the reels would have shown. The rules no longer accept a client grand
win at all. Mini/Minor/Major are small enough for the ledger and stay
client-paid. The lesson: when a prize is too large for a bound, the browser
must not be the one who decides it won.

**A batch is refused as a whole, so every ceiling in it must fit the biggest
honest write.** The turtle rescue pays with two writes in one batch: the user
document takes the coins under the grand-road ceiling (2,611,800) and the
turtle document ends the quest under `isLifetimeStep`. That second ceiling
was left at the ordinary-rescue figure (1,305,900) when the grand roads were
added, so a Fortune-10 rescue on the longest road won the locks and got
"the rescue was already spent" instead of the coins, because the attempt is
spent before the locks are picked. When a payout grows, search the rules for
EVERY bound the batch crosses, not just the one on `coins`, and pin each to
the client constant with a test that reads the number out of the rule.

**A daily bound keys on a SERVER STAMP, never on a date the client writes.**
The 2026-09-14 sweep found five clauses that checked "same day" against a
string the writer supplied — the daily bonus, the challenge claim, and the
golf and Word Hunt ledgers — and every one of them was resettable by changing
the string. They all now go through `sameCentralDayAsLastClaim` on the
award's own `request.time` stamp (`dailyTotalOk` for the running totals). The
client mirrors that day with `sameRulesDay` in `dayKey.js`; do not key a new
ledger on `todayDateStr()`.

---

## Baselines

| | |
|---|---|
| Unit tests | ~8,550, all passing — `npm test` |
| Rules tests | ~455 — `npm run test:rules` |
| Lint | **77 problems** — the baseline, not a target |
| First load | **239.2kB gzipped** — `node scripts/perf-budget.mjs`, budget 240.0kB |

**CI runs all of this on every push** — `.github/workflows/ci.yml`. It did not
used to: the only workflow was path-filtered to `firestore.rules`, so the suite
ran on one machine, and a stale `package-lock.json` sat on main for four
releases because nothing ran `npm ci`.

The lint baseline lives in ONE place, `scripts/lint-gate.mjs`, which both
ship.mjs and CI import. **Lower it when a batch is fixed** — the gate is
one-directional, so leaving it high after a cleanup silently re-opens the room.
It was 149; the `no-empty` and `no-unused-vars` backlog is now cleared, and what
is left is mostly `react-hooks/set-state-in-effect`, which needs case-by-case
work inside live game logic rather than a sweep.

Lint above the baseline means the change introduced something. The most common cause is
`react-refresh/only-export-components`: **a component file must not export
constants** — put the data in a `utils/*Looks.js` sibling.

---

## Environment gotchas

- **Never `pkill -f`.** It has killed the agent's own shell here. Use
  `ps -eo pid,args | grep "[p]attern" | awk '{print $1}' | while read p; do kill $p; done`.
- Bare `sleep` in the foreground is blocked. Wait with
  `T=$(( $(date +%s) + 60 )); until [ "$(date +%s)" -ge "$T" ]; do sleep 5; done`.
- Rules tests must run with the proxy unset — `npm run test:rules` already does.
- Chromium is at `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`. Do not
  run `playwright install`.

---

## Comment style

Comments here explain **why**, and specifically **what went wrong that made this
line necessary**. They are long on purpose and they are the reason bugs do not
come back twice. Match the surrounding density; a fix with no explanation of the
failure it prevents is half a fix.

---

## The specialists

`.claude/agents/` holds review agents. Dispatch them **in parallel after the
code is written and the tests pass**, not before:

| Agent | When |
|---|---|
| `qa-adversary` | every change that adds or edits tests |
| `security-breaker` | anything touching `firestore.rules`, coins, or a payout |
| `refactor-scout` | periodically, or when a file passes ~800 lines |
| `ux-scout` | when a screen is being reworked, or on request |
| `sim-player` | before shipping anything a player touches on a phone |

There is no "coder" agent on purpose: writing the change is the main session's
job, and handing it to a cold agent means re-deriving all of the above.
For code review, the built-in `/code-review` skill already exists — use it
rather than a bespoke agent.
