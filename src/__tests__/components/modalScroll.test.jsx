/**
 * modalScroll.test.jsx — a modal taller than the phone must still be usable.
 *
 * The friend card is the tallest in the app: avatar, four stats, a friend
 * code, and five buttons. On a phone its Close button sat below the fold with
 * no way to scroll to it, and because the card fills the screen there was
 * barely any backdrop left to tap instead. The way out of the screen was the
 * one thing you couldn't reach.
 *
 * Two fixes, and this file guards both: every modal scrolls itself rather
 * than trusting the overlay to do it, and the friend card carries a close
 * control that doesn't move.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

const rulesIn = (file) => {
  const bare = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(m => ({ sels: m[1].split(',').map(x => x.trim()), body: m[2] }));
};
const bodyOf = (file, selector) => rulesIn(file)
  .filter(r => r.sels.includes(selector)).map(r => r.body).join(';');

describe('every modal can scroll itself', () => {
  const modal = bodyOf('src/pages/games/golf/css/Golf.css', '.golf-modal');

  it('bounds its height to the screen', () => {
    // Without this it grows past the viewport and the bottom is unreachable.
    expect(modal, '.golf-modal has no rule').toBeTruthy();
    expect(modal).toMatch(/max-height:\s*100%/);
  });

  it('scrolls rather than clipping what does not fit', () => {
    expect(modal).toMatch(/overflow-y:\s*auto/);
  });

  it('does not lean on the overlay alone', () => {
    // The overlay scrolls too, and that SHOULD be enough — but it only works
    // when nothing between the modal and the viewport interferes, and when it
    // fails the symptom is a button you cannot reach rather than anything
    // that looks broken. Both are checked so neither can quietly go away.
    const overlay = bodyOf('src/pages/games/golf/css/Golf.css', '.golf-modal-overlay');
    expect(overlay).toMatch(/overflow-y:\s*auto/);
  });
});

describe('the friend card has a way out that is always on screen', () => {
  const src = fs.readFileSync('src/components/FriendProfileModal.jsx', 'utf8');

  it('renders a close control at the top, not only at the bottom', () => {
    expect(src).toContain('friend-modal-x');
    // Before the buttons, so it is the first thing reachable rather than the
    // last — the Close at the end is what fell off the screen.
    expect(src.indexOf('friend-modal-x')).toBeLessThan(src.indexOf('friend-modal-actions'));
    expect(src).toMatch(/aria-label="Close"/);
  });

  it('pins it so it stays put while the card scrolls under it', () => {
    const x = bodyOf('src/pages/css/FriendsPage.css', '.friend-modal-x');
    expect(x, '.friend-modal-x has no rule').toBeTruthy();
    expect(x).toMatch(/position:\s*sticky/);
  });

  it('gives it a real tap target', () => {
    // A close control too small to hit is the same problem in a new shape.
    const x = bodyOf('src/pages/css/FriendsPage.css', '.friend-modal-x');
    const px = (prop) => Number((x.match(new RegExp(`${prop}:\\s*(\\d+)px`)) || [])[1]);
    expect(px('width')).toBeGreaterThanOrEqual(30);
    expect(px('height')).toBeGreaterThanOrEqual(30);
  });

  it('still closes on the backdrop, for when the card is short', () => {
    expect(src).toContain('className="golf-modal-overlay" onClick={onClose}');
  });
});
