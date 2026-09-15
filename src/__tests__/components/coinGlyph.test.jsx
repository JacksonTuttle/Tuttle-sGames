/**
 * coinGlyph.test.jsx — the coin is drawn, never typed.
 *
 * "The coins on desktop do not look like coins. They just look like boxes."
 * The 🪙 emoji is U+1FA99, added to Unicode in 2020, and a desktop whose
 * emoji font predates it (Windows 10 as shipped, most Linux desktops) draws
 * the fallback box. Every price, balance and payout in the game read "▯ 1,000"
 * on a monitor and never on a phone, which is why nobody here saw it. See
 * components/Coin.jsx for why a fallback font is the wrong fix.
 *
 * Two things are pinned. Markup never carries the emoji again — a scan, the
 * same shape as coinLogCoverage, because the failure is an ABSENCE nobody
 * notices on their own phone. And every place a coin-carrying STRING is
 * rendered passes it through coinText(), which is what keeps the toasts,
 * flash banners and confirm dialogs on the drawn coin too.
 */
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import Coin from '../../components/Coin';
import { coinText, COIN_EMOJI } from '../../utils/coinText';

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__') walk(p, out); }
    else if (/\.(js|jsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const QUOTED = /`[^`]*🪙|'[^']*🪙[^']*'|"[^"]*🪙[^"]*"/;
const files = walk('src');

describe('the coin mark', () => {
  it('renders as an SVG with an accessible name, not a character', () => {
    const { container } = render(<Coin />);
    const svg = container.querySelector('svg.coin-mark');
    expect(svg, 'no svg').toBeTruthy();
    expect(svg.getAttribute('aria-label')).toBe('coins');
    expect(container.textContent).not.toContain(COIN_EMOJI);
  });

  it('coinText swaps every emoji in a string for the mark and leaves other values alone', () => {
    const { container } = render(<span>{coinText('Buy for 🪙 5,000 — 🪙 back')}</span>);
    expect(container.querySelectorAll('svg.coin-mark')).toHaveLength(2);
    expect(container.textContent).toContain('Buy for');
    expect(container.textContent).not.toContain(COIN_EMOJI);
    expect(coinText(42)).toBe(42);
    expect(coinText('no coin here')).toBe('no coin here');
  });
});

describe('nothing in src types the coin emoji into markup', () => {
  const bare = [];
  const stringSites = [];
  for (const f of files) {
    if (f.endsWith('utils/coinText.jsx')) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (!line.includes(COIN_EMOJI)) return;
      const t = line.trim();
      if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return;
      if (QUOTED.test(line)) stringSites.push(`${f}:${i + 1}`);
      else bare.push(`${f}:${i + 1}: ${t.slice(0, 90)}`);
    });
  }

  it('found the string sites at all — a scan matching nothing proves nothing', () => {
    expect(stringSites.length).toBeGreaterThan(10);
  });

  it('HAS NO BARE EMOJI IN JSX — use <Coin /> (or coinText for a string)', () => {
    expect(bare, `\n${bare.join('\n')}\n`).toEqual([]);
  });

  it('A COIN STRING BUILT ON A JSX LINE IS WRAPPED IN coinText RIGHT THERE', () => {
    // The scan above lets a quoted string through because most are built
    // far from where they render and pass through coinText at the sink. A
    // string built INSIDE the markup - `<span>{`+${n} 🪙`}</span>` - has no
    // sink but that line, and the pick-em tile did exactly that: the tiles
    // wore the old emoji while every other coin in the game was drawn.
    const inline = stringSites.filter(site => {
      const [f, n] = site.split(':');
      const line = fs.readFileSync(f, 'utf8').split('\n')[Number(n) - 1];
      return /<\/|\/>|className=/.test(line) && !line.includes('coinText(');
    });
    expect(inline, `\n${inline.join('\n')}\n`).toEqual([]);
  });

  it('every place a coin string is rendered goes through coinText', () => {
    // The sinks: where the strings built elsewhere actually reach the screen.
    // Each must call coinText, or the drawn coin is lost exactly there.
    const sinks = [
      'src/components/ConfirmModal.jsx',
      'src/pages/ShopPage.jsx',
      'src/pages/games/slots/SlotsGame.jsx',
      'src/pages/games/craps/CrapsGame.jsx',
      'src/pages/games/roulette/RouletteGame.jsx',
      'src/pages/games/blackjack/BlackjackTable.jsx',
      'src/pages/games/turtle/TurtleTycoonGame.jsx',
      'src/pages/games/warfare/TurtleWarfareGame.jsx',
    ];
    for (const s of sinks) {
      expect(fs.readFileSync(s, 'utf8'), `${s} renders a coin string without coinText`).toContain('coinText(');
    }
  });
});
