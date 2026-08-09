/**
 * gameLabels.test.js — every game key that can reach a screen must have a
 * display name.
 *
 * A missing label doesn't throw; it falls back to the raw key, so a friend
 * playing Word Hunt read as "Playing wordHunt". That's invisible to every
 * other kind of test, because the code path works perfectly — it just says
 * the wrong thing.
 *
 * So this reads the source itself: it collects the game keys actually passed
 * to setActiveGame and to InviteFriendButton, and checks each one against
 * GAME_LABELS. Add a game and forget its label, and this fails.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { GAME_LABELS, GAME_INFO, gameLabel } from '../../utils/gameInfo';

/** Every .jsx/.js file under src, so a new game can't hide in a new folder. */
function sourceFiles(dir = 'src', out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.jsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

const sources = sourceFiles().filter(f => !f.includes('__tests__'));
const allCode = sources.map(f => fs.readFileSync(f, 'utf8')).join('\n');

/** Keys written to a friend's activeGame — these become "Playing X". */
function statusKeys() {
  const keys = new Set();
  for (const m of allCode.matchAll(/setActiveGame\([^)]*?game:\s*'([^']+)'/gs)) keys.add(m[1]);
  return [...keys];
}

/** Keys that can be invited — these become "invited you to X". */
function inviteKeys() {
  const keys = new Set();
  for (const m of allCode.matchAll(/<InviteFriendButton[^>]*?game="([^"]+)"/gs)) keys.add(m[1]);
  return [...keys];
}

describe('game labels', () => {
  it('finds the game keys in the source at all (guards the test itself)', () => {
    // If the scan silently matched nothing, the checks below would pass
    // vacuously and this file would be worthless.
    expect(statusKeys().length).toBeGreaterThanOrEqual(8);
    expect(inviteKeys().length).toBeGreaterThanOrEqual(2);
  });

  it('labels every game that can appear in a friend status', () => {
    const missing = statusKeys().filter(k => !GAME_LABELS[k]);
    expect(missing, `these would render raw, e.g. "Playing ${missing[0]}": ${missing.join(', ')}`)
      .toEqual([]);
  });

  it('labels every game that can be invited', () => {
    const missing = inviteKeys().filter(k => !GAME_LABELS[k]);
    expect(missing, `these would render raw in an invite: ${missing.join(', ')}`).toEqual([]);
  });

  it('labels every room game GAME_INFO knows about', () => {
    for (const key of Object.keys(GAME_INFO)) expect(GAME_LABELS[key]).toBeTruthy();
  });

  it('gives room games the same name everywhere', () => {
    // Join copy and status copy drifted before — GAME_INFO said "Golf" while
    // the status said "Golf (Cards)" for the same game.
    for (const [key, info] of Object.entries(GAME_INFO)) {
      expect(info.label).toBe(GAME_LABELS[key]);
    }
  });

  it('spells Word Hunt properly', () => {
    expect(gameLabel('wordHunt')).toBe('Word Hunt');
  });

  it('distinguishes the two golfs', () => {
    expect(GAME_LABELS.golf).not.toBe(GAME_LABELS.dailyGolf);
  });

  it('falls back to the key rather than rendering nothing', () => {
    expect(gameLabel('somethingNew')).toBe('somethingNew');
    expect(gameLabel(undefined)).toBeUndefined();
  });
});
