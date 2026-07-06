# TuttlesGames

A mobile-first multiplayer game platform built with React, Three.js and Firebase.
Play card games against friends in real time, challenge an AI, or grind the
brutal 3D **Daily Golf** course — all from your phone at
[tuttlesgames.com](https://tuttlesgames.com).

## Games

### Daily Golf (3D)
A daily mini-golf challenge rendered in Three.js. Everyone plays the **same 3
holes each day** (seeded by the date); one official round per day, then the
global leaderboard settles it.

- **110-hole course pool**, par 3–5 only, tuned to the real ball physics: max
  driver carry is ~305 units, so par-4+ cups are provably unreachable in one
  shot (a test suite enforces this for every hole)
- **Hazards & gimmicks** — water, bunkers, OB trees, wind that curves flight,
  one-way **teleporters**, conveyor **speed boosts**, **bounce pads**, and
  floating **elevated platforms**
- **Scoring** — full tour vocabulary from Condor (−4) to Double Bogey, with
  tour-style tie ranks (T1, T2, …) on the leaderboard
- **Leaderboards** — Global and Friends tabs, browsable back through previous
  days, with live-resolved names/photos and a Founder badge
- **Stats** — rounds played, best round, daily Wins / Runner-ups / Thirds
- Admins can swap the day's course (synced to all players via Firestore),
  reset scores, play any hole, and rename players

### Golf (card game)
A 6-card game where the goal is the **lowest score**. Cards sit in a 3×2 grid;
matching cards in a column cancel to zero. Knocking ends the round — but the
**Curt Rule** stacks +10 penalties on a knocker who gets beaten.

### Five Crowns (card game)
An 11-round rummy variant on a 116-card, 5-suit deck. Each round deals more
cards and shifts the wild rank; build books and runs and go out cheap. A live
"Sitting at" readout shows what your hand would score right now.

### Blackjack *(test mode)*
A single persistent 6-seat table, AI-filled until humans sit down. Coin
economy with a daily bonus, chip betting, and Perfect Pairs / 21+3 /
Insurance side bets. The table drives itself transactionally — no host needed.

**Shared multiplayer features (Golf & Five Crowns)**
- Real-time rooms over Firestore snapshots (no polling), 6-character join codes
- Up to 8 players; host can add up to 6 AI opponents (Easy/Medium/Hard) and
  kick AI seats from the lobby to free them for humans
- Disconnected players are replaced by AI and can reconnect mid-game;
  host migration if the host leaves
- Lobby chat, friend invites, ready-up flow, win streaks

**Platform features**
- Friends system (6-char friend codes, requests, DMs, game invites)
- Per-game rules available in-game via the "?" button
- App-wide sound toggle (synthesized Web Audio effects — no audio files)
- Admin controls: per-game rollout status (enabled / test / hidden), beta users

## Tech Stack

| Layer | Library |
|---|---|
| UI | React 19 + Vite 7 |
| 3D | Three.js via @react-three/fiber + drei |
| Routing | React Router 7 |
| Auth | Firebase Auth |
| Database | Cloud Firestore |
| Styling | Hand-built CSS design system + Tailwind CSS v4 utilities |
| Testing | Vitest + Testing Library (jsdom) |
| Icons | Lucide React |
| Deploy | GitHub Pages via `gh-pages` |

**Tailwind note:** Tailwind v4 runs in utilities-only mode — Preflight (the
base reset) is deliberately not imported, so the hand-built "Midnight Card
Lounge" design system keeps full control of base styles. One caveat: Tailwind
emits utilities inside `@layer utilities`, and the legacy game CSS is
unlayered — unlayered CSS always wins over layered CSS. So use Tailwind
freely on **new** elements, but when overriding a legacy class (e.g. width or
padding on `.dg-btn`), use an inline `style` — a utility class will silently
lose that fight.

## Getting Started

```bash
npm install
npm run dev        # vite dev server
npm run test:run   # full vitest suite
npm run build      # production build (version injected from package.json)
```

## Deploying

```bash
git add . && git commit -m "..." && git push   # commit source first
npm run deploy                                  # build + publish to gh-pages
```

GitHub Pages serves the `gh-pages` branch at tuttlesgames.com (CNAME in
`public/`). GitHub's automatic "pages build and deployment" workflow
occasionally fails with *"Deployment failed, try again later"* — re-running
`npm run deploy` (or re-running the failed job in the Actions tab) sorts it out.

## Project Structure

```
src/
├── components/          # shared UI: PlayingCard, CardGrid, RulesButton,
│                        #   LobbyPlayerList, PlayerAvatar, ConfirmModal, …
├── hooks/               # shared hooks: presence, turn alerts, win streaks, …
├── utils/               # shared logic: deck, friends, dailyGolf (Firestore),
│                        #   admin/roles, preferences, synthesized sound, …
├── pages/
│   ├── auth/            # login, signup, profile, ProtectedRoute guard
│   ├── games/
│   │   ├── golf/        # card golf: AI + multiplayer + lobby + rules + logic
│   │   ├── fivecrowns/  # five crowns: AI + multiplayer + lobby + rules + logic
│   │   ├── blackjack/   # persistent table + rules + logic
│   │   └── dailyGolf/
│   │       ├── DailyGolfGame.jsx    # game controller + screens + HUD
│   │       ├── DailyGolfScene.jsx   # Three.js scene: input, ball, camera, aim
│   │       ├── scene/               # scene modules:
│   │       │   ├── constants.js     #   world scale + coordinate helpers
│   │       │   ├── Platform.jsx     #   segments, rough, seamless walls
│   │       │   ├── water.jsx        #   shimmer textures + downwind drift
│   │       │   ├── decor.jsx        #   palms, rocks, shader grass field
│   │       │   ├── pads.jsx         #   teleporter/boost/bounce visuals
│   │       │   └── objects.jsx      #   bunkers, cup, waving flag, trees
│   │       ├── components/          # Leaderboard (+CommentBox),
│   │       │                        #   AlreadyPlayedScreen
│   │       └── utils/
│   │           ├── physics.js       # the ball engine (pure, unit-tested)
│   │           ├── scoring.js       # chip classes, yardage, date helpers
│   │           ├── persistence.js   # localStorage round progress
│   │           └── courses.js       # the 110-hole course pool
│   ├── GamesPage.jsx    # game selection / home
│   ├── MyStatsPage.jsx  # win streaks, records, Daily Golf placements
│   └── SettingsPage.jsx # sound toggle + admin rollout controls
│
└── __tests__/           # mirrors src/ — includes a course validator that
                         #   checks all 110 holes against the physics rules
```

## Architecture Notes

**Daily Golf physics as pure functions** — the entire ball simulation
(`utils/physics.js`) mutates a plain game-state object and knows nothing about
React or Three.js. The scene calls `updateFlying`/`updateRolling`/`checkCup`
per frame; tests drive the same functions headlessly.

**Course design rules are executable** — `courses.test.js` validates every
hole: par 3–5 only, tee→cup distance scaling with par (≥ 260/340/400), par-4+
cups beyond a single wind-assisted max flight (~305 units + drift), islands
either exactly connected or ≥ 24 units apart (closer breaks wall rendering and
lets the ball bridge the gap), all hops flyable, and every special pad on a
platform.

**Shared card components** — `PlayingCard` and `CardGrid` are game-agnostic.
Adding a new card game means importing these instead of rebuilding card
rendering from scratch.

**Multiplayer sync** — all card-game state lives in a single Firestore
document per room. Every client subscribes via `onSnapshot`; the host is the
only client that writes AI moves and round transitions. Blackjack instead uses
`runTransaction` so any connected client can safely drive the shared table.

**Profiles resolve live** — score docs and room seats freeze a copy of
name/photo at write time, but display surfaces resolve fresh values from
`users/{uid}` so renames and new pictures propagate. Friend requests use
deterministic `fromUid_toUid` doc ids so duplicates are structurally impossible.

**"Midnight Card Lounge" theme** — a shared art-deco felt-and-gold visual
identity (`--felt`, `--ink`, `--gold` custom properties in `index.css`)
underlies every screen; each game layers its own accent on top (e.g. Five
Crowns' garnet `.fc-scope` overrides).

## Firestore

Collections: `golfRooms`, `fivecrownRooms`, `blackjackTables`, `users`,
`friendCodes`, `friendRequests`, `friendships`, `gameInvites`, `dmThreads`,
`dailyGolfScores`, `dailyGolfCourses`, `appConfig`.

Security rules live in the Firebase console. Key invariants:
- every doc is writable only by the user(s) it names — no cross-user writes,
  with a narrow `friendUids` exception and admin-email overrides
- `dailyGolfCourses` and `appConfig` are admin-write only
- daily scores are self-write; admins may delete for daily resets
