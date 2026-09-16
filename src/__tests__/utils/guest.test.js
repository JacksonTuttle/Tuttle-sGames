/**
 * guest.test.js — the capability table behind guest mode.
 *
 * These are the rules the whole app defers to, so they're pinned explicitly:
 * a wrong answer here doesn't fail loudly, it silently opens something that
 * was meant to need an account (or closes something meant to be the free
 * taste of the app).
 */
import { describe, it, expect } from 'vitest';
import {
  isGuest, isGuestProfile, can, limitCopy, limitForGame, randomGuestName,
  isGuestModeDisabled, GUEST_BLOCKED_GAMES, GUEST_LIMITS,
} from '../../utils/social/guest';

const guest = { isAnonymous: true };
const member = { isAnonymous: false, email: 'someone@example.com' };

describe('isGuest', () => {
  it('is true only for an anonymous session', () => {
    expect(isGuest(guest)).toBe(true);
    expect(isGuest(member)).toBe(false);
    expect(isGuest(null)).toBe(false);
    expect(isGuest(undefined)).toBe(false);
  });
});

describe('isGuestProfile', () => {
  // isGuest() reads the CURRENT session's token, which says nothing about
  // anyone else. Telling whether another player is a guest — to hide "Add
  // Friend" on them — needs the flag on their profile doc instead.
  it('reads the flag off another player\'s profile', () => {
    expect(isGuestProfile({ displayName: 'Guest 4821', guest: true })).toBe(true);
    expect(isGuestProfile({ displayName: 'Jackson', guest: false })).toBe(false);
  });

  it('treats a profile with no flag as a member, not a guest', () => {
    // Every account that predates guest mode has no `guest` field at all.
    expect(isGuestProfile({ displayName: 'Jackson' })).toBe(false);
    expect(isGuestProfile(undefined)).toBe(false);
    expect(isGuestProfile(null)).toBe(false);
  });

  it('is not fooled by a truthy non-true value', () => {
    expect(isGuestProfile({ guest: 'false' })).toBe(false);
    expect(isGuestProfile({ guest: 1 })).toBe(false);
  });
});

describe('can', () => {
  it('lets a signed-in member do everything', () => {
    for (const capability of Object.keys(GUEST_LIMITS)) {
      expect(can(capability, member)).toBe(true);
    }
  });

  it('blocks a guest from everything that accumulates', () => {
    expect(can('hostRoom', guest)).toBe(false);
    expect(can('casino', guest)).toBe(false);
    expect(can('daily', guest)).toBe(false);
    expect(can('friends', guest)).toBe(false);
    expect(can('shopBuy', guest)).toBe(false);
    expect(can('earnCoins', guest)).toBe(false);
    expect(can('stats', guest)).toBe(false);
    // A guest has no profile to edit and no account to delete - the session
    // is anonymous and ends on sign-out. /edit-profile sits behind this one.
    expect(can('account', guest)).toBe(false);
    // "Tuttle's Challenges should only be available to members, no guests."
    expect(can('challenges', guest)).toBe(false);
    // "Guests shouldn't be able to see the shop or leaderboards."
    expect(can('shop', guest)).toBe(false);
    expect(can('leaderboards', guest)).toBe(false);
    // The two idle games sold themselves with the dailies' pitch - "Daily
    // Golf, the Weekly course, Daily Time Trial" - none of which is a turtle.
    expect(can('idle', guest)).toBe(false);
  });

  it('leaves the free taste of the app open to guests', () => {
    // Not in the limits table, so not restricted: joining a game someone
    // else hosts, playing AI, and browsing the shop.
    expect(can('joinRoom', guest)).toBe(true);
    expect(can('playAI', guest)).toBe(true);
    expect(can('shopBrowse', guest)).toBe(true);
  });
});

describe('limitForGame', () => {
  it('maps the casino games to the casino pitch', () => {
    for (const g of ['blackjack', 'craps', 'roulette', 'slots']) {
      expect(limitForGame(g)).toBe('casino');
    }
  });

  it('maps every fully-blocked daily game to the daily pitch', () => {
    for (const g of ['dailyGolf', 'dailyRacer']) {
      expect(limitForGame(g)).toBe('daily');
    }
  });

  it('returns nothing for the games guests are meant to play', () => {
    // Word Hunt is openable: its Play for Fun mode records nothing, so the
    // game itself needs no account. The daily board inside it is gated on
    // can('daily') by the screen, not by blocking the whole route.
    for (const g of ['golf', 'fivecrowns', 'grandPrix', 'dailyWordHunt']) {
      expect(limitForGame(g)).toBeNull();
    }
  });
});

describe('GUEST_BLOCKED_GAMES', () => {
  it('never blocks the card games or Grand Prix', () => {
    expect(GUEST_BLOCKED_GAMES).not.toContain('golf');
    expect(GUEST_BLOCKED_GAMES).not.toContain('fivecrowns');
    expect(GUEST_BLOCKED_GAMES).not.toContain('grandPrix');
  });

  it('blocks all four casino games and the two ranked-only dailies', () => {
    expect(GUEST_BLOCKED_GAMES.sort()).toEqual(
      ['blackjack', 'craps', 'dailyGolf', 'dailyRacer', 'roulette', 'slots']);
  });

  it('does not block Word Hunt, which has a mode that records nothing', () => {
    expect(GUEST_BLOCKED_GAMES).not.toContain('dailyWordHunt');
  });
});

describe('limitCopy', () => {
  it('gives every limit a title and a reason that sells the account', () => {
    for (const capability of Object.keys(GUEST_LIMITS)) {
      const copy = limitCopy(capability);
      expect(copy.title).toMatch(/create an account/i);
      expect(copy.reason.length).toBeGreaterThan(20);
    }
  });

  it('is null for something that was never a guest limit', () => {
    expect(limitCopy('joinRoom')).toBeNull();
  });
});

describe('randomGuestName', () => {
  it('reads as an obviously temporary name', () => {
    expect(randomGuestName()).toMatch(/^Guest \d{4}$/);
  });
});

describe('isGuestModeDisabled', () => {
  it('recognises the provider-switched-off error and nothing else', () => {
    expect(isGuestModeDisabled({ code: 'auth/operation-not-allowed' })).toBe(true);
    expect(isGuestModeDisabled({ code: 'auth/network-request-failed' })).toBe(false);
    expect(isGuestModeDisabled(undefined)).toBe(false);
  });
});
