# TuttlesGames

A mobile-first multiplayer card game platform built with React and Firebase. Play against friends in real time or challenge an AI opponent — all from your phone.

## Games

### Golf (Card Game)
A 6-card game where the goal is the **lowest score**. Each player's 6 cards are arranged in a 3×2 grid. Cards in the same column that match cancel each other out (worth 0 points). After 9 holes the player with the lowest total wins.

**Modes**
- **Play vs AI** — 1–3 AI opponents at Easy / Medium / Hard difficulty, 3–18 holes
- **Multiplayer** — host a room with a 6-character code, friends join from anywhere

**Multiplayer features**
- Real-time updates via Firestore (no polling)
- Disconnected players are automatically replaced by an AI and can reconnect mid-game
- Host migration — if the host leaves, the next human player takes over seamlessly
- Starting player rotates each round (like a dealer button)

## Tech Stack

| Layer | Library |
|---|---|
| UI | React 19 + Vite 7 |
| Routing | React Router 7 |
| Auth | Firebase Auth |
| Database | Cloud Firestore |
| Styling | Plain CSS (no framework) |
| Testing | Vitest + Testing Library |
| Icons | Lucide React |
| Deploy | GitHub Pages via `gh-pages` |

## Getting Started

```bash
# Install dependencies
npm install

# Start the dev server
npm run dev

# Run tests
npm test

# Build for production
npm run build

# Deploy to GitHub Pages
npm run deploy
```

## Project Structure

```
src/
├── components/
│   ├── Cards.css          # Shared playing card & grid styles
│   ├── PlayingCard.jsx    # Single card renderer (face-up / face-down / selectable)
│   └── CardGrid.jsx       # 3×2 card grid used by all game screens
│
├── hooks/
│   ├── usePresence.js     # Firebase heartbeat — detects disconnected players
│   └── useToast.js        # Auto-dismiss toast notifications
│
├── utils/
│   ├── deck.js            # Generic deck utilities (shuffle, score, hand complete)
│   └── format.js          # Shared string helpers (shortName)
│
├── pages/
│   ├── auth/              # Login, create account, forgot/reset password, edit profile
│   ├── games/
│   │   └── golf/
│   │       ├── GolfAIGame.jsx          # Single-player vs AI
│   │       ├── GolfMultiplayerGame.jsx # Real-time multiplayer game screen
│   │       ├── GolfHostGame.jsx        # Create a multiplayer room
│   │       ├── GolfJoinGame.jsx        # Join by room code
│   │       ├── GolfLobby.jsx           # Pre-game lobby
│   │       ├── GolfHowToPlay.jsx       # Rules screen
│   │       ├── css/Golf.css            # Golf-specific layout styles
│   │       └── utils/gameLogic.js      # Golf game logic & AI
│   ├── GamesPage.jsx      # Game selection / home screen
│   ├── SettingsPage.jsx   # User settings
│   └── HomePage.jsx       # Tab shell (Games / Settings)
│
└── __tests__/             # Vitest test suites (51 tests)
    ├── utils/
    ├── components/
    └── games/golf/
```

## Architecture Notes

**Shared card components** — `PlayingCard` and `CardGrid` are game-agnostic. Adding a new card game means importing these instead of rebuilding card rendering from scratch.

**Dynamic card sizing** — card dimensions use CSS custom properties (`--cw`, `--ch`) driven by `clamp()` and `dvw` units. All font sizes and border radii derive from these variables, so cards scale proportionally across every screen size with no media queries.

**Card flip animation** — triggered by React's key-change remount trick: `key={idx + '-' + card.faceUp}`. When a card flips, the key changes, the component remounts, and the CSS `@keyframes card-flip-reveal` animation fires automatically.

**Multiplayer sync** — all game state lives in a single Firestore document (`golfRooms/{roomId}/gameState`). Every client subscribes via `onSnapshot`. The host is the only client that writes AI moves and round transitions, preventing race conditions.

## Firebase Setup

Create a `.env` file (or set environment variables) with your Firebase project credentials:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```
