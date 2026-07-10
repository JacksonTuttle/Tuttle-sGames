import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { shortName, formatLastSeen, isOnline, formatPlaytime } from '../../utils/format';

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
