import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import TutorialShell from '../../../components/TutorialShell';
import {
  SCENES, ready, DEMO_BOARD, DEMO_PATH, SCORE_LENGTHS,
} from './utils/wordHuntTour';
import {
  GRID, WORD_HUNT_SECONDS, MIN_WORD_LEN, isAdjacent, scoreForWord, wordFromPath,
} from './utils/gameLogic';
import { loadDictionary } from '../../../utils/daily/dailyWordHunt';
import './css/WordHunt.css';

/**
 * WordHuntTutorial — where the points actually are.
 *
 * ── THE INTERFACE TEACHES ITSELF; THE SCORING DOES NOT ──────────────────────
 *
 * Nobody is confused about what to do here — there is a grid and you drag
 * across it. What decides whether ninety seconds is fun or frustrating is
 * something the screen never says: THE SCORE DOUBLES WITH EVERY EXTRA LETTER.
 * Somebody hunting for three-letter words is playing a much worse game than
 * somebody hunting for six-letter ones, and they have no way to find that out
 * except by watching a better player.
 *
 * Then the two smaller ones: tiles connect DIAGONALLY, which people trace past
 * for a whole round without noticing, and the clock does not stop.
 *
 * ── THE PRACTICE BOARD HAS NO CLOCK ─────────────────────────────────────────
 *
 * The only part of the real game deliberately left out. Ninety seconds of
 * pressure is the thing a tutorial should remove, not reproduce — somebody
 * learning where the points are should be able to stare at the grid. The
 * scoring, the adjacency rule and the dictionary are all the real ones.
 */
export default function WordHuntTutorial({ onClose }) {
  const [best, setBest] = useState(null);

  return (
    <TutorialShell
      scenes={SCENES}
      onClose={onClose}
      ready={(scene) => ready(scene, { traced: !!best })}
      renderArt={(scene) => <Art scene={scene} />}
      afterBody={(scene) => (scene.id === 'done' && best ? (
        <div className="tut-note">
          Your best was <b>{best.word}</b> for <b>{best.points.toLocaleString()}</b>.
        </div>
      ) : null)}
      takeover={(scene, { next }) => (scene.id === 'play' ? (
        <PracticeBoard
          onDone={(r) => { setBest(r); next(); }}
          onSkip={() => { setBest({ word: '—', points: 0 }); next(); }}
        />
      ) : null)}
    />
  );
}

/**
 * The 4×4 grid, using the game's own tile markup so it looks like the game.
 *
 * ── `illustrative` EXISTS BECAUSE THE LINE HID THE WORD ──────────────────────
 *
 * The live grid draws the trace as a 16-unit stroke over the tiles, and that is
 * right in the game: the player's own finger is on the glass, they know which
 * letters they just picked, and the fat line is feedback about where the finger
 * has been.
 *
 * In the teaching scene it is exactly wrong. The picture IS the lesson — "this
 * path spells RATES, and look, two of its steps are diagonal" — and a stroke
 * that thick covers four of the five letters it is pointing at. Screenshotted
 * at 390px the word was unreadable and only the caption underneath said what it
 * was; jsdom had no opinion, because jsdom cannot see.
 *
 * So the illustration gets a thin translucent line and a dot on the first
 * tile — order and direction still legible, letters still readable. The
 * practice board keeps the game's own fat stroke, because there it should feel
 * like the game.
 */
function Board({
  board, path, illustrative = false,
  onPointerDown, onPointerMove, onPointerUp, gridRef,
}) {
  const at = (i) => [(i % GRID) * 100 + 50, Math.floor(i / GRID) * 100 + 50];
  return (
    <div
      className="wh-grid"
      ref={gridRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {board.map((tile, i) => (
        <div key={i} className={`wh-tile${path.includes(i) ? ' selected' : ''}`}>{tile}</div>
      ))}
      <svg className="wh-path-svg" viewBox="0 0 400 400" aria-hidden="true">
        {path.length >= 2 && (
          <polyline
            points={path.map(i => at(i).join(',')).join(' ')}
            fill="none"
            stroke={illustrative ? 'rgba(255,255,255,0.6)' : 'var(--wh-path, rgba(255,255,255,0.85))'}
            strokeWidth={illustrative ? 7 : 16}
            strokeLinecap="round" strokeLinejoin="round"
          />
        )}
        {illustrative && path.length > 0 && (
          // Sized to ring the TILE, not the letter. At r=11 it sat on the
          // glyph and turned the R into a Q — which is a funny way to fail a
          // scene whose whole job is showing which word was traced.
          <circle cx={at(path[0])[0]} cy={at(path[0])[1]} r="34"
            fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="3.5" />
        )}
      </svg>
    </div>
  );
}

function Art({ scene }) {
  if (scene.art === 'scores') {
    /**
     * The doubling shown as the actual numbers, straight from scoreForWord.
     * Said as "the score doubles" it is a fact people nod at; seen as
     * 100 → 1,600 it is the reason to change how you play.
     */
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
        {SCORE_LENGTHS.map(n => (
          <div key={n} style={{
            display: 'flex', alignItems: 'center', gap: 10,
            padding: '7px 12px', borderRadius: 10, background: 'rgba(255,255,255,0.06)',
          }}>
            <span style={{ flex: 1, fontSize: '0.82rem' }}>{n} letters</span>
            <span style={{
              fontWeight: 900,
              color: n >= 6 ? '#4ade80' : n >= 5 ? '#fbbf24' : 'rgba(255,255,255,0.65)',
            }}>
              {scoreForWord('x'.repeat(n)).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (scene.art === 'clock') {
    return (
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: '3rem', fontWeight: 900, color: '#fbbf24' }}>
          {WORD_HUNT_SECONDS}
        </div>
        <div style={{ fontSize: '0.78rem', opacity: 0.8 }}>seconds, no pause</div>
      </div>
    );
  }

  // grid / done — the demo word traced on the demo board, so the diagonal and
  // the adjacency rule are shown rather than described.
  return (
    <div>
      <Board board={DEMO_BOARD} path={DEMO_PATH} illustrative />
      <div style={{ textAlign: 'center', marginTop: 8, fontWeight: 900, color: '#4ade80' }}>
        {wordFromPath(DEMO_BOARD, DEMO_PATH)} — {scoreForWord(wordFromPath(DEMO_BOARD, DEMO_PATH)).toLocaleString()}
      </div>
    </div>
  );
}

/** Loads the real dictionary once, and reports its state without setState. */
const dict = { set: null, state: 'idle', listeners: new Set() };
function startDict() {
  if (dict.state !== 'idle') return;
  dict.state = 'loading';
  loadDictionary()
    .then(s => { dict.set = s; dict.state = 'ready'; })
    .catch(() => { dict.state = 'error'; })
    .finally(() => { for (const cb of [...dict.listeners]) cb(); });
}
function useDict() {
  const subscribe = useCallback((cb) => {
    dict.listeners.add(cb);
    startDict();
    return () => dict.listeners.delete(cb);
  }, []);
  const get = useCallback(() => dict.state, []);
  return useSyncExternalStore(subscribe, get, get);
}

/**
 * ── A REAL BOARD, WITH THE CLOCK TAKEN OFF ──────────────────────────────────
 *
 * Deliberately NOT WordHuntGame. That screen owns the timer, the daily board,
 * the coin conversion and the leaderboard write. What this shares is everything
 * that decides whether a word counts: the adjacency rule, the real dictionary
 * and scoreForWord.
 *
 * THE DICTIONARY IS THE REAL ONE, fetched exactly as the game fetches it. A
 * tutorial that accepted any traced letters would teach that gibberish scores,
 * which is worse than teaching nothing — and the first real round would be a
 * surprise.
 */
function PracticeBoard({ onDone, onSkip }) {
  const dictState = useDict();
  const [path, setPath] = useState([]);
  const [found, setFound] = useState([]);
  const [note, setNote] = useState('');
  const gridRef = useRef(null);
  const dragging = useRef(false);
  const pathRef = useRef([]);

  const setBoth = (p) => { pathRef.current = p; setPath(p); };

  /** Which tile is under a pointer — the same geometry the live grid uses. */
  const cellAt = (x, y) => {
    const el = gridRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const col = Math.floor(((x - r.left) / r.width) * GRID);
    const row = Math.floor(((y - r.top) / r.height) * GRID);
    if (col < 0 || col >= GRID || row < 0 || row >= GRID) return null;
    return row * GRID + col;
  };

  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = true;
    const idx = cellAt(e.clientX, e.clientY);
    if (idx != null) setBoth([idx]);
  };

  const move = (e) => {
    if (!dragging.current) return;
    const idx = cellAt(e.clientX, e.clientY);
    if (idx == null) return;
    const p = pathRef.current;
    const last = p[p.length - 1];
    if (idx === last) return;
    if (p.length >= 2 && idx === p[p.length - 2]) { setBoth(p.slice(0, -1)); return; }
    if (!p.includes(idx) && (p.length === 0 || isAdjacent(last, idx))) setBoth([...p, idx]);
  };

  const up = () => {
    dragging.current = false;
    const p = pathRef.current;
    setBoth([]);
    if (p.length < MIN_WORD_LEN) { setNote(`Words need at least ${MIN_WORD_LEN} letters.`); return; }
    const word = wordFromPath(DEMO_BOARD, p);
    if (found.some(f => f.word === word)) { setNote(`${word} again — already found.`); return; }
    if (dictState !== 'ready' || !dict.set?.has(word.toLowerCase())) {
      setNote(dictState === 'error'
        ? 'Could not load the dictionary just now.'
        : `${word} is not in the dictionary.`);
      return;
    }
    const points = scoreForWord(word);
    const next = [...found, { word, points }];
    setFound(next);
    setNote(`${word} — ${points.toLocaleString()}`);
    const best = next.reduce((b, f) => (f.points > b.points ? f : b));
    onDone(best);
  };

  return (
    <div className="tut-wrap">
      <div className="tut">
        <div className="tut-head">
          <span className="tut-n">Practice board · no clock</span>
          <button className="tut-skip" onClick={onSkip}>
            {found.length ? 'Done' : 'Skip the board'}
          </button>
        </div>

        <div className="tut-body" style={{ minHeight: '2.6em' }}>
          {note || (dictState === 'loading'
            ? 'Loading the dictionary…'
            : 'Drag across letters that touch — diagonals count.')}
        </div>

        <Board
          board={DEMO_BOARD}
          path={path}
          gridRef={gridRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
        />

        {found.length > 0 && (
          <div className="wh-found-strip">
            {found.slice(-6).reverse().map(f => (
              <span key={f.word} className="wh-found-chip">{f.word}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
