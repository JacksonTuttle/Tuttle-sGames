/**
 * SymbolGlyph — one reel symbol, drawn where the platform cannot be trusted
 * to draw it.
 *
 * The symbol table in utils/gameLogic.js keeps its emoji `display` strings:
 * the tests read them, the tutorial names them, and the paytable card prints
 * them. But two of those emoji are younger than most desktop emoji fonts —
 * the coin (🪙, 2020) and the life ring (🛟, 2021) — and on a Windows 10
 * machine a spin showed two kinds of empty box rolling past the turtle and
 * the chest. See components/Coin.jsx for the whole story.
 *
 * So the reels and the tutorial ask this for a symbol instead of printing
 * `display`: the two young ones become inline SVGs, everything else is the
 * emoji it always was.
 */
import { SYMBOLS } from '../utils/gameLogic';
import Coin from '../../../../components/Coin';
import LifeRing from '../../../../components/LifeRing';

export default function SymbolGlyph({ id }) {
  const s = SYMBOLS[id];
  if (!s) return null;
  if (s.kind === 'rank') {
    return <span className="slots-sym rank" style={{ color: s.color }}>{s.display}</span>;
  }
  if (id === 'coin') return <span className="slots-sym"><Coin title="Coin" /></span>;
  if (id === 'ring') return <span className="slots-sym"><LifeRing /></span>;
  return <span className="slots-sym">{s.display}</span>;
}
