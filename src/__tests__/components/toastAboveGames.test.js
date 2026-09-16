/**
 * toastAboveGames.test.js — the invite toast is drawn over every game.
 *
 * GlobalGameToast and GlobalDMToast share `.home-toast`, mounted in the app
 * shell so an invite reaches you mid-game. At z-index 300 it sat under the
 * card games' event banner (320), the casino overlays (900) and a dragged
 * Five Crowns card (999): the ping played, the toast was behind the table,
 * and the invite expired unseen. The number lives in HomePage.css; this
 * reads it against every z-index in every game stylesheet, and against the
 * tutorial bubble, so the next overlay a game grows cannot quietly cover it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const cssFiles = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) cssFiles(p, out);
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
};

const toastZ = () => {
  const css = fs.readFileSync('src/pages/css/HomePage.css', 'utf8');
  const block = /\.home-toast\s*\{([^}]*)\}/.exec(css)?.[1] || '';
  return Number(/z-index:\s*(\d+)/.exec(block)?.[1]);
};

describe('the invite toast', () => {
  it('SITS ABOVE EVERY Z-INDEX ANY GAME STYLESHEET SETS', () => {
    const z = toastZ();
    expect(z, 'no z-index on .home-toast').toBeGreaterThan(0);
    const higher = [];
    for (const f of cssFiles('src/pages/games')) {
      const css = fs.readFileSync(f, 'utf8');
      for (const m of css.matchAll(/z-index:\s*(\d+)/g)) {
        if (Number(m[1]) >= z) higher.push(`${path.relative('src', f)} z-index ${m[1]}`);
      }
    }
    expect(higher, `these game layers would cover the toast (${z})`).toEqual([]);
  });

  it('is above the tutorial bubble and below the update banner', () => {
    const z = toastZ();
    // The bubble's own style block, not the rules modal's overlay (2000),
    // which is a modal and may cover the toast while it is open.
    const rules = fs.readFileSync('src/components/RulesButton.jsx', 'utf8');
    const bubble = Number(/const offerStyle = \{[\s\S]*?zIndex:\s*(\d+)/.exec(rules)?.[1]);
    const banner = Number(/z-index:\s*(\d+)/.exec(fs.readFileSync('src/components/UpdateBanner.css', 'utf8'))?.[1]);
    expect(z).toBeGreaterThan(bubble);
    expect(z).toBeLessThan(banner);
  });
});
