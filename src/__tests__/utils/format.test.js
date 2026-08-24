import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { shortName, formatLastSeen, isOnline, formatPlaytime, formatUserStatus, num } from '../../utils/format';

describe('shortName', () => {
  it('shortens a two-word name to "First L."', () => {
    expect(shortName('Jackson Tuttle')).toBe('Jackson T.');
  });

  it('returns a single-word name unchanged', () => {
    expect(shortName('Alice')).toBe('Alice');
  });

  it('uses only the last word for the initial with three-word names', () => {
    expect(shortName('Mary Jane Watson')).toBe('Mary W.');
  });

  it('returns "?" for empty string', () => {
    expect(shortName('')).toBe('?');
  });

  it('handles extra whitespace', () => {
    expect(shortName('  Bob  Smith  ')).toBe('Bob S.');
  });
});

describe('isOnline', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const makeTimestamp = (msAgo) => ({
    toDate: () => new Date(Date.now() - msAgo),
  });

  it('returns true when lastSeen is less than 2 minutes ago', () => {
    expect(isOnline(makeTimestamp(60_000))).toBe(true);
  });

  it('returns false when lastSeen is more than 2 minutes ago', () => {
    expect(isOnline(makeTimestamp(3 * 60_000))).toBe(false);
  });

  it('returns false for null/undefined', () => {
    expect(isOnline(null)).toBe(false);
    expect(isOnline(undefined)).toBe(false);
  });
});

describe('formatLastSeen', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const makeTimestamp = (msAgo) => ({
    toDate: () => new Date(Date.now() - msAgo),
  });

  it('returns "Online" within 2 minutes', () => {
    expect(formatLastSeen(makeTimestamp(30_000))).toBe('Online');
  });

  it('returns minutes ago between 2-60 minutes', () => {
    expect(formatLastSeen(makeTimestamp(5 * 60_000))).toBe('5m ago');
  });

  it('returns hours ago between 1-24 hours', () => {
    expect(formatLastSeen(makeTimestamp(3 * 60 * 60_000))).toBe('3h ago');
  });

  it('returns days ago between 1-7 days', () => {
    expect(formatLastSeen(makeTimestamp(2 * 24 * 60 * 60_000))).toBe('2d ago');
  });

  it('returns "A while ago" beyond 7 days', () => {
    expect(formatLastSeen(makeTimestamp(10 * 24 * 60 * 60_000))).toBe('A while ago');
  });

  it('returns "Offline" for null', () => {
    expect(formatLastSeen(null)).toBe('Offline');
  });
});

describe('formatPlaytime', () => {
  it('returns "< 1m" for under a minute', () => {
    expect(formatPlaytime(45)).toBe('< 1m');
    expect(formatPlaytime(0)).toBe('< 1m');
    expect(formatPlaytime(null)).toBe('< 1m');
  });

  it('returns minutes under an hour', () => {
    expect(formatPlaytime(65)).toBe('1m');
    expect(formatPlaytime(59 * 60)).toBe('59m');
  });

  it('returns hours and minutes under a day', () => {
    expect(formatPlaytime(90 * 60)).toBe('1h 30m');
    expect(formatPlaytime(23 * 3600 + 59 * 60)).toBe('23h 59m');
  });

  it('returns days and hours at a day or more', () => {
    expect(formatPlaytime(26 * 3600)).toBe('1d 2h');
    expect(formatPlaytime(3 * 24 * 3600)).toBe('3d 0h');
  });
});

/**
 * "Shopping" — the one status that isn't a game.
 *
 * Every other status is derived from a game key. The shop has none, so the
 * status branch has to be checked BEFORE the game branch: fall through to
 * it and an activeGame with no key drops straight to "last seen", which is
 * exactly what would have happened here.
 */
describe('formatUserStatus — shopping', () => {
  const now = Date.now();

  it('reads as Shopping, with no game name attached', () => {
    expect(formatUserStatus(now, { status: 'shopping' })).toBe('Shopping');
  });

  it('needs no game key, because the shop is not a game', () => {
    // If this ever required one, GAME_LABELS would need a fake entry and
    // the label drift test would start policing a non-game.
    const status = formatUserStatus(now, { status: 'shopping' });
    expect(status).not.toMatch(/undefined|Playing|lobby/);
  });

  it('still falls back to last seen when they have gone offline', () => {
    const longAgo = now - 1000 * 60 * 60 * 24;
    expect(formatUserStatus(longAgo, { status: 'shopping' })).not.toBe('Shopping');
  });

  it('leaves the game statuses alone', () => {
    expect(formatUserStatus(now, { game: 'wordHunt', status: 'playing' })).toBe('Playing Word Hunt');
    expect(formatUserStatus(now, { game: 'blackjack', status: 'watching' })).toBe('Watching Blackjack');
    expect(formatUserStatus(now, { game: 'golf', status: 'lobby' })).toBe('In Golf (Cards) lobby');
  });
});

describe('the Games page sections', () => {
  const jsx = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');

  it('has no Family Games heading over a single card', () => {
    // Matches the rendered heading, not the word — the code comment
    // explaining the removal mentions it by name.
    expect(jsx).not.toMatch(/games-section-label">Family Games</);
    for (const kept of ['Card Games', 'Casino Games']) {
      expect(jsx).toMatch(new RegExp(`games-section-label">${kept}<`));
    }
  });

  it('puts Word Hunt with Golf, ahead of Racing', () => {
    const golf = jsx.indexOf('GOLF (MINI GOLF) CARD');
    const wordHunt = jsx.indexOf('WORD HUNT CARD');
    const racing = jsx.indexOf('RACING CARD');
    const cardGames = jsx.indexOf('Card Games');
    expect(golf).toBeLessThan(wordHunt);
    expect(wordHunt).toBeLessThan(racing);
    expect(racing).toBeLessThan(cardGames);
  });
});

/**
 * ── ONE NUMBER FORMATTER, AND IT IS THE SAFE ONE ────────────────────────────
 *
 * Eight screens had each defined their own two-line `n()` at the top of the
 * file. Six were `Math.round(x).toLocaleString()`, one was null-safe, and one
 * did not round at all. That is a bug with eight places to hide in:
 * `Math.round(undefined)` is NaN and `NaN.toLocaleString()` is the string
 * "NaN", so any of those screens would print `Upgrade · NaN 🪙` the moment it
 * was handed a value that had not loaded yet. The null-safe variant existed
 * because somebody hit exactly that, once, and fixed it in one file.
 */
describe('the shared number formatter', () => {
  it('NEVER PRINTS NaN, whatever it is handed', () => {
    // The whole reason this is shared. Every one of these reached a screen at
    // some point as a value that had not loaded.
    for (const bad of [undefined, null, NaN, '', 'abc', {}]) {
      expect(num(bad), `${String(bad)} printed as NaN`).toBe('0');
    }
  });

  it('rounds, and groups thousands', () => {
    expect(num(1220)).toBe('1,220');
    expect(num(250000)).toBe('250,000');
    expect(num(1220.4)).toBe('1,220');
    expect(num(1220.6)).toBe('1,221');
  });

  it('keeps zero and negatives readable', () => {
    // A vault can be empty and a loot line can be a debit.
    expect(num(0)).toBe('0');
    expect(num(-1220)).toBe('-1,220');
  });

  it('reads a numeric string, since props arrive from documents', () => {
    expect(num('1220')).toBe('1,220');
  });

  it('IS NOT RE-DEFINED PER SCREEN, which is how the copies drifted apart', () => {
    // The guard, not the behaviour. A new screen that writes its own `n()` at
    // the top of the file is a ninth copy and the next NaN.
    const out = execFileSync('git', ['grep', '-n', '-E', '^const n = \\(', '--', 'src'],
      { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    // Slots is the known exception and is deliberately different — it formats
    // a payout table that is already whole and must not be rounded again.
    const rogue = out.filter(l => !l.startsWith('src/pages/games/slots/'));
    expect(rogue, `these define their own number formatter:\n${rogue.join('\n')}`)
      .toEqual([]);
  });
});
