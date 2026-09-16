/**
 * harness.jsx — every game, rendered on its own, so it can be photographed.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────
 *
 * The README needed a picture of each game and there was no way to take one.
 * The app is behind a sign-in, half the screens need a room with other people
 * in it, and three of the games are WebGL — so `scripts/shot.mjs`, which
 * inlines static markup and the built CSS, cannot reach them: it renders HTML,
 * and a Three.js scene is not HTML until something has run it.
 *
 * So this is a second, tiny Vite app whose entire job is to mount ONE component
 * with plausible props and nothing else. `?s=<name>` picks it. Chromium loads
 * it with SwiftShader, which does real WebGL in software, and the result is the
 * actual game rendering actual geometry — not a mock-up of it.
 *
 * ── WHAT MAKES IT HONEST ────────────────────────────────────────────────────
 *
 * The components are the REAL ones, imported from src/, and the data is the
 * real data: holes come out of the shipped course pool, tracks out of the
 * shipped track catalogue, cards out of the real deck. Nothing here reimplements
 * a screen for the camera. If a picture in the README looks wrong, the game
 * looks wrong.
 *
 * Firebase is stubbed at the module level (see vite.shots.config.js) so no
 * screenshot run can touch live data, and no scene has to be signed in.
 *
 * ── IT IS NOT PART OF THE APP ───────────────────────────────────────────────
 *
 * Separate entry, separate build, separate output directory. It is never
 * bundled into the site and cannot be reached from it.
 */
import { StrictMode, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

import DailyGolfScene from '../src/pages/games/dailyGolf/DailyGolfScene';
import DailyRacerScene from '../src/pages/games/dailyRacer/DailyRacerScene';
import BaseGrid from '../src/pages/games/warfare/BaseGrid';
import SlotsGame from '../src/pages/games/slots/SlotsGame';
import RouletteGame from '../src/pages/games/roulette/RouletteGame';
import CrapsGame from '../src/pages/games/craps/CrapsGame';
import WordHuntGame from '../src/pages/games/wordHunt/WordHuntGame';
import GolfAIGame from '../src/pages/games/golf/GolfAIGame';
import DailyRacerTutorial from '../src/pages/games/dailyRacer/DailyRacerTutorial';
import GrandPrixTutorial from '../src/pages/games/grandPrix/GrandPrixTutorial';
import FiveCrownsAIGame from '../src/pages/games/fivecrowns/FiveCrownsAIGame';
import BlackjackTable from '../src/pages/games/blackjack/BlackjackTable';
import TurtleTycoonGame from '../src/pages/games/turtle/TurtleTycoonGame';
import TurtleWarfareGame from '../src/pages/games/warfare/TurtleWarfareGame';
import DMChatView from '../src/components/DMChatView';
import FriendsPage from '../src/pages/FriendsPage';
import PrivacyPolicy from '../src/pages/legal/PrivacyPolicy';
import VerifyEmail from '../src/pages/auth/VerifyEmail';
import GrandPrixAIGame from '../src/pages/games/grandPrix/GrandPrixAIGame';
import { HOLES } from '../src/pages/games/dailyGolf/utils/courses';
import { TRACKS } from '../src/pages/games/dailyRacer/utils/tracks';
import { createRaceState } from '../src/pages/games/dailyRacer/utils/physics';

import '../src/pages/games/dailyGolf/css/DailyGolf.css';
import '../src/pages/games/dailyRacer/css/DailyRacer.css';
import '../src/pages/games/warfare/css/Warfare.css';
import '../src/pages/games/turtle/TurtleTycoon.css';
import '../src/index.css';

/** A hole with a bit of everything in it — water, bunkers, trees, a dogleg. */
const showHole = () =>
  HOLES.find(h => h.water?.length && h.bunkers?.length && h.trees?.length && h.par >= 4)
  || HOLES.find(h => h.par >= 4)
  || HOLES[0];

function GolfScene() {
  const hole = showHole();
  // The scene reads the ball and the phase off a ref every frame, exactly as
  // the game gives it — put the ball on the tee and leave it there.
  const gsRef = useRef({
    ball: { ...hole.tee, z: 0 },
    vx: 0, vy: 0, vz: 0,
    trail: [],
    phase: 'idle',
    drag: null,
    prevBall: { ...hole.tee, z: 0 },
    strokes: 0,
    hole,
    club: 'iron',
    lipout: 0,
  });
  // ONE REF EACH. Several of these are refs the scene WRITES INTO — it hangs
  // a recenter function on one and pokes DOM nodes through others — so sharing
  // a single ref across them has each overwrite the last, and the camera never
  // gets aimed. That is what the first run of this harness looked like: a
  // correctly rendered course, photographed from under the ground.
  const cancelRef = useRef(null);
  const windArrowRef = useRef(null);
  const windOverlayRef = useRef(null);
  const meterTrackRef = useRef(null);
  const meterNeedleRef = useRef(null);
  const recenterRef = useRef(null);
  return (
    <div style={{ width: '100%', height: '100%' }}>
      <DailyGolfScene
        gsRef={gsRef}
        hole={hole}
        clubDef={{ id: 'iron', name: 'Iron', power: 1, loft: 0.5 }}
        updateFlying={() => {}} updateRolling={() => {}} checkCup={() => false}
        onPhaseChange={() => {}} onStrokesChange={() => {}} onShowHoleResult={() => {}}
        onWallBounce={() => {}} onPowerChange={() => {}}
        cancelRef={cancelRef} windArrowRef={windArrowRef} windOverlayRef={windOverlayRef}
        meterTrackRef={meterTrackRef} meterNeedleRef={meterNeedleRef} onMeterResult={() => {}}
        recenterRef={recenterRef}
        cosmetics={{}}
      />
    </div>
  );
}

function GpTutorialScene() {
  return (
    <div style={{ width: '100%', height: '100%' }}>
      <GrandPrixTutorial onClose={() => {}} />
    </div>
  );
}

function RacerTutorialScene() {
  return (
    <div style={{ width: '100%', height: '100%' }}>
      <DailyRacerTutorial onClose={() => {}} />
    </div>
  );
}

function RacerScene() {
  const track = TRACKS[2] || TRACKS[0];
  // THE REAL STATE FACTORY, not a hand-written object. The scene calls
  // stepCar(rs, dt) every frame, which reads a dozen fields — nearestIdx,
  // cpNext, wallHits, trajectory. A plausible-looking literal missing them
  // renders a black screen, which is what the first attempt here did.
  const rsRef = useRef(null);
  if (!rsRef.current) {
    const rs = createRaceState(track);
    // LET THE PHYSICS DRIVE IT, rather than placing the car by hand. The first
    // attempt dropped it at track.points[9], which is the racing-line sample
    // and not where a car sits on the road — the shot came back with the car
    // parked on the grass beside a perfectly good circuit.
    //
    // Chromium's --virtual-time-budget runs the clock as fast as it can, so
    // opening the throttle and waiting is enough: stepCar puts it exactly where
    // a car goes, because it is the same function that does so in the game.
    rs.phase = 'racing';
    rs.startedAt = 0;
    rs.throttle = 1;
    rsRef.current = rs;
  }
  const noopRef = useRef(null);
  return (
    <div style={{ width: '100%', height: '100%' }}>
      <DailyRacerScene
        rsRef={rsRef} track={track} lightsRef={noopRef}
        onPhaseEvent={() => {}} ghostTrajectory={null} carSkin={null}
      />
    </div>
  );
}

function WarfareRaid() {
  const layout = [
    { type: 'outpost', x: 6, y: 6, level: 4, hp: 900, maxHp: 1400 },
    { type: 'vault', x: 9, y: 9, level: 3 },
    { type: 'mine', x: 3, y: 9, level: 3 },
    { type: 'cannon', x: 4, y: 4, level: 5 },
    { type: 'cannon', x: 9, y: 4, level: 5 },
    ...[4, 5, 6, 7, 8, 9].map(x => ({ type: 'wall', x, y: 3, level: 3 })),
    ...[4, 5, 6, 7, 8].map(y => ({ type: 'wall', x: 3, y, level: 3 })),
  ];
  return (
    <div style={{ padding: 14, maxWidth: 420, margin: '0 auto' }}>
      <BaseGrid layout={layout} showRanges selected={3}
        label="Every defence's reach at once — the planning view" />
    </div>
  );
}

/**
 * The whole screens, mounted for real.
 *
 * These import Firebase and react-router at module scope, which is why the
 * config aliases the SDK to a stub and everything is wrapped in a MemoryRouter
 * below — a screen calling useNavigate outside a router throws before it draws
 * a pixel.
 */
const SCENES = {
  golf: GolfScene,
  racer: RacerScene,
  // The walkthrough's practice lap, which IS the racing screen — see the
  // note in DailyRacerTutorial. Photographed because it shipped once as a
  // top-down SVG that looked nothing like the game, and only a picture of it
  // running with real WebGL shows whether that is fixed.
  racertut: RacerTutorialScene,
  // Grand Prix's walkthrough, whose practice race is the real screen with two
  // cars on it — photographed for the same reason as the racer's.
  gptut: GpTutorialScene,
  warfare: WarfareRaid,
  slots: SlotsGame,
  roulette: RouletteGame,
  craps: CrapsGame,
  wordhunt: WordHuntGame,
  cardgolf: GolfAIGame,
  fivecrowns: FiveCrownsAIGame,
  blackjack: BlackjackTable,
  // Same screen, betting phase — see firestoreStub.js.
  blackjackbet: BlackjackTable,
  tycoon: TurtleTycoonGame,
  warfaregame: TurtleWarfareGame,
  // The screen that shipped unstyled — see screenshots/friendsStub.js.
  friends: FriendsPage,
  friendstats: FriendsPage,
  privacy: PrivacyPolicy,
  verifyemail: VerifyEmail,
  // Reported as looking wrong on a phone. jsdom has no layout, so the only way
  // to check where the bubbles and the input row actually sit is to look.
  dms: () => (
    <DMChatView
      friend={{ uid: 'alice', displayName: 'Alice Whitmore', photoURL: null, lastSeen: Date.now() }}
      onClose={() => {}}
    />
  ),
  grandprix: GrandPrixAIGame,
};

const params = new URLSearchParams(window.location.search);
const name = params.get('s') || 'golf';
const Scene = SCENES[name];

/**
 * ── A RETURNING PLAYER'S PHONE, NOT A FIRST VISIT ────────────────────────────
 *
 * RulesButton offers the walk-through the first time a game is opened, and
 * remembers in localStorage that it has. A headless Chromium starts with an
 * empty localStorage, so every shot was a first visit and the offer sat over
 * the title of seven screens - "Tuttle Slot Time", "AMERICAN ROULETTE", the
 * card tables' opponent row. These are photographs of the games, not of the
 * onboarding, so the flag is set the way a second visit would find it. The
 * keys are the `gameKey` props in src/pages/games; a game added without one
 * here simply photographs with its offer showing, which is visible at once.
 */
for (const g of ['golf', 'fivecrowns', 'blackjack', 'craps', 'roulette', 'slots',
  'wordhunt', 'dailygolf', 'dailyracer', 'grandprix']) {
  try { localStorage.setItem(`tg.tutorialSeen.${g}`, '1'); } catch { /* fine */ }
}

/**
 * ── PRESSING BUTTONS, BECAUSE SOME GAMES OPEN ON A MENU ─────────────────────
 *
 * The card games open on a setup screen — how many opponents, how hard, how
 * many rounds — and a picture of that is a picture of a form, not of a game.
 * Getting to the table needs a tap, and Chromium's command line has no way to
 * click anything.
 *
 * So the page clicks for itself. `?go=Start Game` finds the button whose label
 * contains that text and presses it, once the screen has had a moment to
 * settle; several can be chained with `|`.
 *
 * It looks for a real <button> and dispatches a real click, so whatever the
 * game does in response is whatever it does for a player. Nothing here reaches
 * inside a component to set state.
 */
const clicks = (params.get('go') || '').split('|').map(t => t.trim()).filter(Boolean);
if (clicks.length) {
  let i = 0;
  const press = () => {
    const wanted = clicks[i];
    const button = [...document.querySelectorAll('button')]
      .find(b => (b.textContent || '').toLowerCase().includes(wanted.toLowerCase()) && !b.disabled);
    if (button) {
      button.click();
      i += 1;
      if (i >= clicks.length) return;
    }
    // Retried rather than fired once: the button may not exist yet, and after a
    // click the next screen needs a frame to render before its buttons appear.
    setTimeout(press, 250);
  };
  setTimeout(press, 600);
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MemoryRouter>
      {Scene ? <Scene /> : <pre style={{ color: '#e8d5a9', padding: 20 }}>
        {`no scene "${name}" — try: ${Object.keys(SCENES).join(', ')}`}
      </pre>}
    </MemoryRouter>
  </StrictMode>,
);
