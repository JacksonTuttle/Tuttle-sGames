# TuttlesGames

[![CI](https://github.com/JacksonTuttle/Tuttle-sGames/actions/workflows/ci.yml/badge.svg)](https://github.com/JacksonTuttle/Tuttle-sGames/actions/workflows/ci.yml)
[![Firestore rules](https://github.com/JacksonTuttle/Tuttle-sGames/actions/workflows/deploy-firestore-rules.yml/badge.svg)](https://github.com/JacksonTuttle/Tuttle-sGames/actions/workflows/deploy-firestore-rules.yml)

**[tuttlesgames.com](https://tuttlesgames.com)**

A dozen games, one coin economy, and no backend.

<img src="docs/screens/golf.png" width="250" alt="3D mini golf: a par 4 with a dogleg, a bunker and trees, ball on the tee">
<img src="docs/screens/grandprix.png" width="250" alt="Grand Prix: four cars on the starting grid with live standings">

<sub>Both of these are the app rendering itself — see the note at the end of the
games section.</sub>

TuttlesGames is a phone-first arcade: 3D mini golf, a word game, two racing
modes, two idle games, two card games and a small casino — all sharing one
currency, one friends list, one set of daily challenges and one leaderboard
convention. It's a React app talking straight to Firestore. There is no
server, no cloud function, and nothing that runs on a schedule. Everything
that looks like it happened overnight was actually *derived from the date* the
moment you opened the app.

That single constraint — **no server** — is the reason for most of the design
decisions in this repository, and the rest of this document is largely about
what it costs and how it's paid for.

---

## Table of contents

- [The games](#the-games)
- [The platform around them](#the-platform-around-them)
- [How it's built](#how-its-built)
- [The no-server problem](#the-no-server-problem)
- [Firestore as the entire backend](#firestore-as-the-entire-backend)
- [The `users/{uid}` expression budget](#the-usersuid-expression-budget)
- [Trust boundaries: what actually holds](#trust-boundaries-what-actually-holds)
- [Testing](#testing)
- [Running it](#running-it)
- [Deploying](#deploying)
- [Project layout](#project-layout)

---

## The games

### ⛳ Golf — 3D mini golf

<img src="docs/screens/golf.png" width="240" alt="3D mini golf: a par 4 with a dogleg, bunker and trees, ball on the tee">


The biggest thing here, and four modes on one course engine.

| Mode | What it is |
|---|---|
| **Daily** | 5 holes, the same 5 for everybody, one official attempt. Top three split placement coins the next day. |
| **Weekly** | An 18-hole course that stands all week. Replay it as often as you like; your best round is the one that counts. |
| **Tournament** | A three-round knockout, a round a day, a new one every three days. Everyone who enters plays Round 1, **half the field and everyone tied on the line** goes through, the survivors play Round 2, and the top two play a championship. Two attempts a round — three in the championship — and no free re-roll: making the cut pays 10,000 on its own. |
| **Play for fun** | A fresh course, unlimited, nothing recorded. Coins are capped per day so it can't out-earn everything else. |

- A **260-hole pool**, par 3–5 only, tuned to the actual ball physics. Maximum
  driver carry is ~305 units, so a par-4 cup is *provably* unreachable in one
  shot — and a test proves it, hole by hole, for all 260.
- Water, bunkers, out-of-bounds trees, wind that curves flight, one-way
  teleporters, conveyor speed boosts, bounce pads and floating platforms.
- Full tour vocabulary from Condor (−4) to Double Bogey, with tour-style tie
  ranks (T1, T2, …).
- Global and Friends leaderboards, browsable back through previous days.

### 🔤 Word Hunt

<img src="docs/screens/wordhunt.png" width="240" alt="Word Hunt: a 4x4 letter grid with a 90-second timer">


A 90-second board. Drag through adjacent tiles — diagonals count — to spell
3+ letter words. Scoring doubles per letter: 3 letters = 100, 4 = 200, 5 =
400, and up. **Daily** is one official attempt on the same seeded board as
everyone else; **For Fun** is a fresh random board as often as you want.

The leaderboard expands each player's words biggest-first, and marks in purple
any word **nobody else found**.

### 🏎️ Racing

<img src="docs/screens/racer.png" width="240" alt="Daily Racer: the car on the start line under the gantry">
<img src="docs/screens/grandprix.png" width="240" alt="Grand Prix: four cars on the grid with live standings">


- **Daily Time Trial** — one track a day from a **118-track pool**, one
  official run, plus practice runs against a ghost car recorded from the day's
  fastest lap.
- **Grand Prix** — real-time multiplayer racing against friends, bumping
  included, or against AI.

Tracks are authored as Trackmania-style segment recipes (`straight`, `turn`)
and compiled into a centreline the physics and the renderer share. The compiler
closes every lap into a real circuit itself, using a **Dubins path** — the
shortest route between two poses with a bounded turn radius — so the connector
can never kink or curl its walls back over the road.

### 🐢 Turtle Traveler Tycoon

<img src="docs/screens/tycoon.png" width="240" alt="Turtle Traveler Tycoon: hatching a turtle, choosing colour and pattern">


An idle game. Your turtle finds coins while the app is shut and goes on quests
that take *real* hours — two, six, twelve. Upgrade his fortune, speed, shell
and satchel; he brings back artifacts, hits milestones, and eventually earns a
tiger to hunt with while you wait. A prestige loop resets him for permanent
multipliers.

Time is the server's, always: `serverTimestamp()` stamps the departure and the
security rules refuse a claim before it's due. A player who changes their phone
clock gets nothing.

### ⚔️ Turtle Warfare

<img src="docs/screens/warfare.png" width="300" alt="Turtle Warfare: the base editor with every defence's range drawn at once">


Build a base on a grid, let its mines fill a treasury while you sleep, and let
your walls and towers fight off whoever comes for it. Then go and take someone
else's.

The important design decision: **a raid can only ever reach the treasury**,
and even a perfect one leaves half of it. Your coins from golf, the tables and
the road aren't in this game at all. Losing buys you a shield — the worse your
day goes, the more protected you are — which is what stops the weakest base
being farmed all day by everybody.

The battle sim (`utils/raid.js`) is a pure function of state and a tick:
pathfinding, target selection, splash damage and defence fire, with nothing in
it that touches React, Firestore or the clock. The screen draws whatever the
state currently says.

Both idle games open a **walkthrough by themselves** the first time you start
fresh. Warfare's raid scene isn't a mockup — it's the real `RaidScreen`
running the real sim against a real generated base, for free.

### 🃏 Card games

<img src="docs/screens/cardgolf.png" width="240" alt="Card Golf: a dealt table against an AI opponent">
<img src="docs/screens/fivecrowns.png" width="240" alt="Five Crowns: a dealt hand">


- **Golf (cards)** — six cards in a 3×2 grid, lowest score wins, columns that
  match cancel to zero. Knocking ends the round, but the **Curt Rule** stacks
  +10 on a knocker who gets beaten.
- **Five Crowns** — an 11-round rummy variant on a 116-card, 5-suit deck. Each
  round deals one more card and moves the wild rank. A live "Sitting at"
  readout shows what your hand scores right now.

Both play against AI (Easy/Medium/Hard) or in real-time rooms: 6-character
join codes, up to 8 players, AI seats the host can add and kick, disconnected
players replaced by AI and able to reconnect mid-game, host migration, lobby
chat and friend invites.

### 🎰 The casino

<img src="docs/screens/blackjack.png" width="240" alt="Blackjack: a live table, dealer and two seats dealt">
<img src="docs/screens/blackjack-betting.png" width="240" alt="Blackjack: placing a bet, with the chip selector, running total and side bets">
<img src="docs/screens/slots.png" width="240" alt="Slots: the reels, jackpot banner and bet controls">
<img src="docs/screens/roulette.png" width="240" alt="Roulette: the betting cloth and chip tray">
<img src="docs/screens/craps.png" width="240" alt="Craps: the table layout">


**Tuttle Slot Time** (with a four-tier progressive jackpot), **Blackjack** (a
single persistent 6-seat table that drives itself transactionally — no host),
**Roulette** and **Craps**. All in play money, all with a house edge, and all
under one hard daily ceiling on net winnings (see
[Trust boundaries](#trust-boundaries-what-actually-holds)).

---

> <sub>**Every screenshot on this page is the game itself, not a mock-up.**
> `npm run shots` builds a harness that mounts each real component with the real
> data — holes from the shipped course pool, tracks from the shipped catalogue,
> a Blackjack table dealt by the same `dealRound()` the game uses — and drives a
> headless browser at it. The 3D shots are the actual renderer: Chromium does
> the WebGL in software, so a machine with no GPU still photographs the real
> course. See `scripts/shots.mjs`.</sub>

## The platform around them

**Coins.** One play-money currency across everything (no real-world value, no
purchases). The daily bonus starts at 100 and **doubles every day of your
streak** up to 25,000; miss a day and it resets.

**Tuttle's Challenges.** Three a day — one Easy, one Medium, one Hard — paying
an Uncommon, Rare and Legendary loot box. The day's three are derived from the
date, so everyone gets the same set with no server involved. A challenge can
only ask for something a game already counts, which is what stops the
catalogue growing faster than the games can report.

**The shop** is a five-item window onto the cosmetics catalogue that moves
every midnight, picked **longest-unseen-first** rather than by a daily dice
roll — an unlucky item would otherwise go months without appearing.

**Loot boxes** pay a shop item worth somewhere in the box's advertised range.
The roll is deliberately *not* uniform — it's `min + span · rᵏ`, crowding
results toward the bottom so the top end is a genuine jackpot while each tier
still returns about 90% of its price on average.

**The marketplace** lets players sell items to each other. It's the only place
in the app where one person's write moves another person's property, and
Firestore rules cannot bind two documents' writes together — so listing an
item *removes* it from your inventory into the listing doc, meaning for the
whole life of a listing nobody holds the item and two people can't claim it.

**Friends** — 6-character friend codes, requests, DMs, game invites, live
"Playing …" status, and a shared cross-game win streak.

<img src="docs/screens/dm-chat.png" width="240" alt="Direct messages: a conversation with a friend, with read state and timestamps">

**Guests** can play without an account. A guest is a Firebase *anonymous* auth
user, not a parallel identity system, so they hold a real uid and can sit in
real rooms — they just carry no balance, no stats and no leaderboard entries.
What a guest may do lives in one table (`utils/guest.js`) that every screen
asks, so the answer can't drift between the games list, the route guard and
the thing being guarded.

**Admin** controls per-game rollout (`enabled` / `test-all` / `test-admin` /
`disabled`), beta users, course and track overrides, daily resets, and coin
grants. Only admins can give out coins.

---

## How it's built

| Layer | Choice |
|---|---|
| UI | React 19 + Vite 7 |
| 3D | Three.js via `@react-three/fiber` + `drei` |
| Routing | React Router 7 |
| Auth | Firebase Auth (email/password, Google, Apple, anonymous) |
| Database | Cloud Firestore |
| Styling | A hand-built CSS design system + Tailwind v4 utilities |
| Tests | Vitest + Testing Library (jsdom), plus the Firestore emulator |
| Icons | Lucide React |
| Hosting | GitHub Pages via `gh-pages` |

**Tailwind note.** Tailwind v4 runs in utilities-only mode — Preflight is
deliberately not imported, so the hand-built "Midnight Card Lounge" design
system keeps control of base styles. One caveat: Tailwind emits utilities
inside `@layer utilities`, and the legacy game CSS is unlayered — and
unlayered CSS always beats layered CSS. Use Tailwind freely on **new**
elements; when overriding a legacy class, use an inline `style`, because a
utility class will silently lose that fight.

**CSS source order.** Every game stylesheet is imported by its own component,
so it lands *after* `index.css`. A bare class selector in `index.css` loses to
a game's own rule no matter what media query wraps it — app-wide rules for
game screens must carry the screen's own class.

---

## The no-server problem

There is no backend. Nothing runs at midnight. So anything that has to "happen"
on a schedule is instead **computed from the date** by every client
independently, and every client has to get the same answer.

That shape shows up everywhere:

- **Today's course, board, track and challenges** are drawn by a seeded RNG
  keyed on the date. There is exactly one generator in the app
  (`utils/seededRng.js`) and it is frozen: change a constant in it and every
  course anybody has ever played changes with it.
- **Placements settle lazily.** Nobody pays out yesterday's top three. Instead
  each player's document carries a **watermark** — the last period they've been
  paid through — and the next time they open the app, the client works out which
  periods are unpaid, ranks the leaderboard itself, and writes its own prize
  while advancing the watermark. The rule requires the watermark to strictly
  advance, so the same prize can never be paid twice. The tournament pays the
  same way, into the same "Your Winnings" modal as the daily games.
- **The tournament schedule** is a function of the date: which round is live,
  who made the cut, when the next one opens.
- **Midnight is Central Time**, everywhere, for everything — one rollover for
  the bonus, the courses, the shop, the challenges and the caps.

The upside is that the whole app is a static bundle on GitHub Pages. The
downside is that the client is the one doing the arithmetic, which is what the
next two sections are about.

---

## Firestore as the entire backend

`firestore.rules` is ~3,200 lines and is, functionally, the server. It's the
only thing between a browser console and the database, so it's written to be
read: every non-obvious clause carries a comment saying what attack it stops.

Collections: `users`, `turtles`, `bases`, `raids`, `battles`, `listings`,
`coinLog`, `casinoBets`, `slotsJackpot`, `challengeDays`, `challengeConfig`,
`challengeBacklog`, `golfRooms`, `fivecrownRooms`, `grandPrixRooms`,
`blackjackTables`, `friendCodes`, `friendRequests`, `friendships`,
`gameInvites`, `dmThreads`, `shopTags`, `customTags`, `appConfig`,
`dailyGolfScores`, `dailyGolfCourses`, `weeklyGolfScores`,
`weeklyGolfCourses`, `golfTournamentScores`, `dailyRacerTimes`,
`dailyRacerBests`, `dailyRacerGhosts`, `dailyRacerTracks`,
`dailyWordHuntScores`, `dailyWordHuntBoards`.

Two Firestore facts shaped a lot of the code:

**Rules cannot bind two documents' writes together.** Each write in a batch is
judged on its own, against the state that existed *before* the batch, and a
`get()` inside a rule reads committed state — never the batch it's part of. So
"the buyer paid **and** the seller was paid" is not something a rule can
require. The marketplace is built to make that unenforceable step as small as
possible rather than to pretend it isn't there.

**This project can't deploy composite indexes.** Every query is therefore a
single equality filter with no `orderBy`, and the sorting happens on the
client. That's why leaderboards read a day's documents and rank them in JS
rather than asking Firestore for the top ten.

---

## The `users/{uid}` expression budget

Worth its own section, because it's the constraint most likely to bite the next
change.

Firestore caps a rule at **1000 expressions**, and `users/{uid}` sits at that
cap. It's the most-written document in the app — coins, streaks, stats,
placements, inventory, equipped items, challenge progress, per-game rate-limit
stamps — and its rule is a dispatcher of thirty-odd narrow clauses, each
allowing exactly one kind of move.

Three things measured the hard way:

1. Adding a standard placement branch broke the marketplace escrow write —
   not because the branches conflicted, but because the whole ruleset stopped
   compiling.
2. **Moving the branch later in the dispatcher does not help.** The cost is
   the entire expression tree, not the path a given write takes through it.
3. Removing one existing branch while adding one fits exactly. The gap is one
   branch wide.

So a new capability on the user document is a budget negotiation, not an
append. The tournament payout branch, for instance, is written as leanly as it
can be while still being safe:

```
|| (affected.hasOnly(['tourPlacementsThrough', 'coins'])
      && after.get('tourPlacementsThrough', '') > before.get('tourPlacementsThrough', '')
      && after.get('coins', 100) - before.get('coins', 100) >= 0
      && after.get('coins', 100) - before.get('coins', 100) <= 260000)
```

When something new needs state, the first question is whether it can live in
its own collection instead — which is why the turtle lives in `turtles/{uid}`
and the base in `bases/{uid}` rather than as fields on the user.

---

## Trust boundaries: what actually holds

The client computes payouts. That's a deliberate trade-off, so the rules are
written to bound the *damage* rather than to re-derive the answer.

**Server timestamps are the clock.** Every rate-limited action — a spin, a
roll, a hole, a raid, a quest claim — stamps `serverTimestamp()` and the rule
compares against it. A device clock is never trusted for anything that pays.

**Bounds that can't be compounded.** For a long time each casino write was
bounded against the player's own balance: "a win can't exceed N times what
you're holding." That bounds one write and nothing else — every win raises the
balance the next win is measured against. At the Slots multiplier it compounded
from 100 coins past a billion in three writes, one per second. The fix was a
**daily ceiling on net winnings** (`utils/gamblingLedger.js`): however many
writes are sent, and however fast, the day's total gain stops. A ceiling cannot
be compounded past.

**Watermarks, not idempotency keys.** Placement prizes advance a monotonic
watermark field in the same write that pays them, so a replayed write is
rejected by the rule rather than deduplicated by the client.

**Every coin that moves is logged.** `coinLog` records uid, source, amount and
balance for every faucet and sink in the app — the daily bonus, golf, Word
Hunt, placements, the shop, boxes, the marketplace, sell-backs, admin grants
and the tables. A test walks the source and fails if a code path moves coins
without logging where they came from.

**Audits are read-only.** `statsAudit.js` reconciles the placement counters on
a user document against the leaderboards they were derived from, because an
earlier non-atomic settle inflated some counters for admin accounts (which
match `allow write: if isAdminEmail()` and bypass every validator).

### The Firebase config in `src/firebase.js` is not a leaked secret

It gets flagged on sight, so it is worth stating plainly: a Firebase Web API
key is a **public project identifier**, not a credential. It says which project
a request is for. It grants nothing. Google publishes it in their own quickstart
and documents that it is safe to include in client code, which is unavoidable
anyway — a browser app has to ship whatever it uses to reach the backend.

What actually controls access is `firestore.rules`, which is why that file is
2,400 lines, has 406 tests against a real emulator, and deploys through its own
gated workflow. A key with no rules behind it would be a disaster; rules are the
security boundary, and here they are the thing under test.

The one credential in this project that **is** secret is the service account the
rules workflow authenticates with. It lives in a GitHub Actions secret, holds
`roles/firebaserules.admin` and nothing else, and so can rewrite rules but
cannot touch data, billing or auth.

---

## Knowing when it breaks

<img src="docs/screens/errorlog.png" width="330" alt="The admin error panel: three grouped faults, each with how many times and how many people, the route, and the build">

Every bug this project has fixed was reported by a person noticing something
odd — someone texting "did not get the 1100 coins I robbed him of". That works
until it doesn't, so the app reports its own now.

`utils/errorLog.js` catches render errors (through an `ErrorBoundary`), thrown
events and unhandled rejections, and writes them to a `clientErrors` collection
an admin panel reads back. There is no server to send them to and no third
party involved — Firestore is already loaded, authenticated and covered by
rules, so a report costs nothing that isn't already paid for.

Three things decide whether a tool like this is worth having:

**It counts people separately from times.** One player hitting a bug fifty
times is a bad screen; fifty players hitting it once is an outage. A raw feed
shows those identically, so the panel groups by fault and puts both numbers on
the row, newest first — a fault that stopped two builds ago is history.

**It cannot flood.** The error most worth catching is a render loop, and a
render loop throwing every frame would write thousands of documents a minute
because of the very bug the log exists to report. Repeats are written once per
fingerprint per ten minutes, with a hard per-session ceiling on top for a page
falling apart in a new way each frame.

**It cannot make things worse.** A logger that throws inside an error handler
turns a caught bug into an uncaught one. Every path is wrapped, including the
parts that run before a promise exists.

What it keeps is the message, the stack, the route, the build and the writer's
uid — and nothing else. The uid is there because the first question is always
whether it hit one person or everyone. Routes are stripped of ids before they
are written (`/golf/game/A7X2` → `/golf/game/:id`), because a room code names
who was in it.

Stacks are minified: no source maps are published, so a trace reads like
`a.b is not a function (index-Dx.js:1:48213)`. Worth less than a Sentry trace
and not worth nothing — the message, the route and the build locate most faults
in a codebase this size. The component stack the boundary appends survives
minification and is the readable half.

### The site itself

`.github/workflows/uptime.yml` fetches `version.json` from the live domain every
two hours. That one file is the only thing in the build with a stable name —
everything else Vite emits is content-hashed — so asking for it proves four
things at once: Pages is up, the domain resolves, TLS is valid, and what came
back is *this app* rather than a 404 page that happens to answer 200.

A failure opens one issue and comments on it thereafter, rather than opening
twelve a day about the same outage.

Every two hours rather than every five minutes because GitHub bills a job by
the minute rounded up, so a fifteen-second curl costs a full minute: twelve runs
a day is about 360 minutes a month, where every thirty minutes would be 1,440 —
most of the allowance spent watching a site that is nearly always fine, and no
runners left for a fix when one is needed.

### Confirming an email address

New accounts made with an email and a password must confirm the address before
they can play. Guests, Google sign-ins and every account that existed before
this shipped are untouched — see `src/utils/auth/emailVerification.js` for why
each, and note that the check reading only `emailVerified` would have locked out
every current player on the day it deployed.

The confirmation is a **six-digit code**, and that is the reason this repo now
has a `functions/` directory at all. Firebase's own verification mail carries a
LINK: its templates substitute `%LINK%`, `%EMAIL%`, `%DISPLAY_NAME%` and
`%APP_NAME%`, and there is no way to put six digits of your own into it. So the
mail has to be ours — and once it is ours, the code has to be generated
server-side, or the browser that invented it knows it and anybody willing to
open developer tools reads it out and types it back. A code the person being
verified already holds verifies nothing.

So one small server exists, and does only this: makes the code, hashes it,
mails it, and checks it. No game logic moved.

What makes six digits worth anything is not the digits — a million of anything
is a short afternoon for a script. It is the three limits around them, each for
a specific attack: **five attempts** per code, **fifteen minutes** of life, and
a **one-minute cooldown with an hourly cap** on sends, because "resend" is
otherwise a button that mails a stranger on demand. All three are tested as
arithmetic in `src/__tests__/utils/verificationCodes.test.js`.

**It is off until somebody turns it on, and nothing breaks meanwhile.**
`utils/auth/verificationCode.js` treats "no such function" as a normal answer
and falls back to Firebase's link email, so signing up works before the
functions are deployed, works after, and switches over by itself. Turning it on
needs three things that cannot live in a repository: the Blaze plan, three SMTP
credentials, and the repository variable `FUNCTIONS_ENABLED` set to `true`. All
of it is done through web forms rather than a terminal — the credentials go in
as repository *secrets* and the deploy workflow carries them into Google Secret
Manager, because the documented `firebase functions:secrets:set` route needs a
logged-in CLI and this project is run from a phone. The full list is at the top
of `.github/workflows/deploy-functions.yml`.

### One thing only the owner can set

**Turn on a spending alert for Actions minutes.** It is an account setting, not
a file in this repo, so nothing here can do it:
*GitHub → Settings → Billing and plans → Spending limits*. Without it the first
sign that CI has eaten the allowance is a queue with no runners, which arrives
at the same moment as whatever fix is waiting to go out.

---

## Testing

```
6,000 unit tests    across 144 files          npm test
  406 rules tests   against the emulator      npm run test:rules
```

Both run on every push and every pull request — see
[`.github/workflows/ci.yml`](.github/workflows/ci.yml). The rules tests are a
separate job so a red build says which half broke without opening the logs.

A few conventions that the suite leans on hard:

**Sabotage verification.** A test that claims to enforce something is only
believed once the rule it guards has been broken on purpose and the test has
been watched to fail. The failure mode this catches is subtle: a sabotage that
produces a rules *error* rather than a laxer rule will also "fail" the test, so
it has to be checked that the sabotage actually applied.

**Vacuous tests are the recurring enemy.** A test that renders a component and
asserts something that was never on screen passes forever. Several in this repo
carry comments naming the exact bug they used to miss — a guest guard that
tested nothing, a watermark test that passed with the comparison inverted, a
detector that matched the tutorial's own artwork instead of the raid screen.

**Executable design rules.** `courses.test.js` validates every one of the 260
holes: par 3–5 only, tee-to-cup distance scaling with par, par-4+ cups beyond
a single wind-assisted maximum flight, islands either exactly connected or ≥ 24
units apart, every hop flyable, every special pad on a platform. The track pool
is checked the same way — no track's road may run inside another section of its
own road.

**`repoIntegrity.test.js`** checks that every file the code imports exists in
`git ls-files`, not just on disk. It exists because a case-only filename
mismatch, bridged by an untracked symlink, made the repository unbuildable by
anybody but the machine it was written on — and stayed hidden for months.

**`desktopLayout.test.js`** parses the built CSS and asserts that every class
styled in the wide-screen block is actually rendered somewhere, because
"model correct but never reaches the DOM" is the most common bug class here.

---

## Running it

```bash
npm install
npm run dev          # Vite dev server
npm test             # the full unit suite, once
npm run test:watch   # the same, in watch mode
npm run test:rules   # rules tests against the Firestore emulator
npm run lint         # eslint against the baseline in scripts/lint-gate.mjs
npm run ci           # lint + tests, the same pair CI runs
npm run build        # production build (version injected from package.json)
npm run quality      # file sizes, Sonar rules, copy-paste, orphaned exports
```

`npm run test:rules` starts a Firestore emulator, so it needs the proxy
environment variables cleared if you're behind one:

```bash
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy npm run test:rules
```

Versions are `major.minor.patch.build` in `package.json`, injected into the
bundle at build time and shown in Settings — so a bug report can name the
build it came from.

---

## Deploying

There are **two** deploys, and they are not the same one.

```bash
git add . && git commit -m "..." && git push   # source to main
npm run deploy                                 # build + publish to gh-pages
```

GitHub Pages serves the `gh-pages` branch at tuttlesgames.com (CNAME in
`public/`). GitHub's automatic "pages build and deployment" job occasionally
fails with *"Deployment failed, try again later"* — re-running `npm run deploy`
sorts it out.

**Firestore rules deploy separately.** `npm run deploy` does not touch
Firebase. `.github/workflows/deploy-firestore-rules.yml` publishes
`firestore.rules` on any push to `main` that changes it, using a service
account scoped to Firebase Rules Admin and nothing else. **When a change
includes a rules change, wait for that workflow to go green before deploying
the site** — shipping a client that writes fields the live rules still reject
means every one of those writes fails silently. That gap has caused real bugs
before: guest limits enforced only in the client, and Daily Racer rejecting
every run on 51 tracks.

---

## Project layout

```
src/
├── components/            shared UI: PlayingCard, CardGrid, RulesButton,
│                          PlayerAvatar, ConfirmModal, LobbyPlayerList, …
├── hooks/                 presence, turn alerts, win streaks, playtime
├── utils/                 the models. Pure logic and Firestore access, with
│                          no JSX: coins, challenges, shop, lootBox,
│                          marketplace, escrow, friends, guest, admin,
│                          seededRng, golfTournament, turtle, base, raid,
│                          slots/roulette/craps, coinLog, gamblingLedger, …
├── pages/
│   ├── auth/              login, signup, profile, ProtectedRoute
│   ├── games/
│   │   ├── dailyGolf/     the 3D golf engine
│   │   │   ├── DailyGolfScene.jsx    Three.js scene: input, ball, camera
│   │   │   ├── scene/                platform, water, decor, pads, objects
│   │   │   └── utils/
│   │   │       ├── physics.js        the ball engine (pure, unit-tested)
│   │   │       ├── scoring.js        chip classes, yardage, date helpers
│   │   │       └── courses.js        the 260-hole pool
│   │   ├── dailyRacer/    time trial + the 118-track pool and its compiler
│   │   ├── grandPrix/     real-time multiplayer racing
│   │   ├── wordHunt/      daily + for-fun boards
│   │   ├── turtle/        Turtle Traveler Tycoon (and the tiger)
│   │   ├── warfare/       Turtle Warfare: base editor, raid screen, tutorial
│   │   ├── golf/          card golf: AI, multiplayer, lobby, rules
│   │   ├── fivecrowns/    five crowns: AI, multiplayer, lobby, rules
│   │   └── blackjack|craps|roulette|slots/
│   ├── GamesPage.jsx      the home screen: bonus, challenges, game cards
│   ├── MyStatsPage.jsx    records, streaks, placements
│   ├── ShopPage.jsx       shop, loot boxes, inventory, marketplace
│   └── SettingsPage.jsx   sound, admin rollout controls
│
├── __tests__/             mirrors src/, plus repoIntegrity and desktopLayout
└── firestore.rules        the backend
```

### A note on the comments

Files in `utils/` open with a long header explaining not just what the module
does but **what went wrong before it worked that way**. That's deliberate. Most
of the non-obvious code here is non-obvious because of a specific bug, a
specific Firestore limit, or a specific thing a player did — and a comment that
only describes the current behaviour gets deleted by the next person who thinks
they see a simpler way.

---

*Play money only. No real-world value, no purchases, nothing to cash out.*

---

## Licence

[MIT](LICENSE). The code is free to read, learn from and reuse.

The name, the artwork and the hosted game at tuttlesgames.com are not part of
that — the licence covers the source, not the arcade.
