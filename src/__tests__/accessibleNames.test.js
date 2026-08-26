/**
 * accessibleNames.test.js — every button says what it does, to everybody.
 *
 * ── WHY A SCAN AND NOT A RENDER ─────────────────────────────────────────────
 *
 * A button whose only content is `←` has no accessible name. A screen reader
 * announces it as "button" and nothing else, so the single most-used control in
 * the app — the back button on every screen — was unusable without sight, and
 * so were the close buttons on the modals and the plus/minus on the bet
 * stepper.
 *
 * Sixty-five of them. That is not a bug in one screen; it is a habit, and a
 * habit needs something that fails when it comes back rather than a fix applied
 * once. Rendering every screen to check would need each one mounted with a room
 * and a signed-in user; reading the source finds all of them in a second and
 * catches the sixty-sixth on the day it is written.
 *
 * ── WHAT COUNTS AS A NAME ───────────────────────────────────────────────────
 *
 * Text a reader can pronounce, an `aria-label`, or a `title`. A glyph is not a
 * name: `←`, `✕`, `−` and `+` all render as pictures and announce as nothing.
 * Emoji are the same — a button reading only 🔁 is a button reading nothing.
 *
 * ── THE REGEX IS WRITTEN BACKWARDS ON PURPOSE ───────────────────────────────
 *
 * Finding `<button ...>` with a forward `[^>]*` attribute match does not work
 * in this codebase: nearly every button has `onClick={() => …}`, and the arrow's
 * `>` ends the attribute match in the wrong place. The first version of this
 * scan reported 8 of the 65 for exactly that reason, and looked like it had
 * found them all.
 *
 * So it finds the CLOSING tag of a glyph-only button and walks back to the
 * opening one, which has no such ambiguity.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function jsxFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== '__tests__') jsxFiles(p, out); }
    else if (entry.name.endsWith('.jsx')) out.push(p);
  }
  return out;
}

/** Buttons whose whole content is one to three non-word characters. */
const GLYPH_BUTTON = />\s*(&#\d+;|[^\w\s<>{}]{1,3})\s*<\/button>/g;

function namelessButtons(src) {
  const found = [];
  for (const m of src.matchAll(GLYPH_BUTTON)) {
    const open = src.lastIndexOf('<button', m.index);
    if (open < 0) continue;
    const attrs = src.slice(open, m.index);
    if (attrs.includes('aria-label') || attrs.includes('title=')) continue;
    found.push({ line: src.slice(0, open).split('\n').length, glyph: m[1] });
  }
  return found;
}

describe('every button has an accessible name', () => {
  const files = jsxFiles('src');

  it('read the components at all — a scan of nothing passes everything', () => {
    expect(files.length).toBeGreaterThan(60);
  });

  it('FINDS THE GLYPH BUTTONS IT IS LOOKING FOR', () => {
    // The guard against the failure this scan already had once: a pattern that
    // matches nothing reports a clean codebase. Fed a button it must catch, it
    // has to catch it.
    const bad = `<button className="x" onClick={() => go('/home')}>&#8592;</button>`;
    expect(namelessButtons(bad)).toHaveLength(1);
    // And one with a label is fine.
    const good = `<button aria-label="Back" onClick={() => go('/home')}>&#8592;</button>`;
    expect(namelessButtons(good)).toHaveLength(0);
    // As is one that says something out loud.
    expect(namelessButtons('<button onClick={x}>Back</button>')).toHaveLength(0);
  });

  it('LEAVES NOBODY GUESSING WHAT A BUTTON DOES', () => {
    const offenders = [];
    for (const f of files) {
      for (const { line, glyph } of namelessButtons(fs.readFileSync(f, 'utf8'))) {
        offenders.push(`${f}:${line} — a button reading only "${glyph}"`);
      }
    }
    expect(offenders,
      `these buttons have no accessible name:\n  ${offenders.join('\n  ')}\n`
      + 'A screen reader announces them as "button" and nothing else. Add an '
      + 'aria-label saying what it does — Back, Close, Increase.')
      .toEqual([]);
  });
});
