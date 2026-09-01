import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as adminModule from '../../utils/social/admin';
import fs from 'fs';

vi.mock('../../firebase', () => ({ db: {} }));

const mockSetDoc = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ _col: col, _id: id })),
  setDoc: (...args) => mockSetDoc(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
}));

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('isAdmin', () => {
  it('is true only for the admin email', () => {
    expect(adminModule.isAdmin({ email: 'jacksontuttlemail@gmail.com' })).toBe(true);
    expect(adminModule.isAdmin({ email: 'someone@gmail.com' })).toBe(false);
    expect(adminModule.isAdmin(null)).toBe(false);
  });

  it('is NOT true for the placeholder address that used to be on the list', () => {
    /**
     * 'admin@gmail.com' sat in ADMIN_EMAILS beside the real address, here and
     * in firestore.rules. It is a placeholder nobody in this family owns —
     * which made it worse than a real address, because it was an UNCLAIMED
     * account that would have made an admin of whoever registered it first.
     * The rule is the control, but a stale list here would still have put the
     * badge and the admin screens in front of them.
     */
    expect(adminModule.isAdmin({ email: 'admin@gmail.com' })).toBe(false);
    expect(adminModule.ADMIN_EMAILS).toEqual(['jacksontuttlemail@gmail.com']);
  });
});

describe('view as a player', () => {
  const theAdmin = { email: 'jacksontuttlemail@gmail.com' };
  const aPlayer = { email: 'someone@gmail.com' };

  afterEach(() => adminModule.setViewingAsPlayer(false));

  it('turns isAdmin off while previewing', () => {
    // Every admin control in the app asks isAdmin, so overriding it here is
    // what makes the preview reach all of them at once.
    expect(adminModule.isAdmin(theAdmin)).toBe(true);
    adminModule.setViewingAsPlayer(true);
    expect(adminModule.isAdmin(theAdmin)).toBe(false);
  });

  it('keeps isRealAdmin true, so the toggle stays reachable', () => {
    // If this followed the preview too, the switch would hide itself the
    // moment it was turned on and there'd be no way back to admin.
    adminModule.setViewingAsPlayer(true);
    expect(adminModule.isRealAdmin(theAdmin)).toBe(true);
  });

  it('restores admin when switched back off', () => {
    adminModule.setViewingAsPlayer(true);
    adminModule.setViewingAsPlayer(false);
    expect(adminModule.isViewingAsPlayer()).toBe(false);
    expect(adminModule.isAdmin(theAdmin)).toBe(true);
  });

  it('never promotes a non-admin', () => {
    adminModule.setViewingAsPlayer(false);
    expect(adminModule.isRealAdmin(aPlayer)).toBe(false);
    expect(adminModule.isAdmin(aPlayer)).toBe(false);
    expect(adminModule.isRealAdmin(null)).toBe(false);
  });

  it('persists, so a reload does not silently hand admin back', () => {
    adminModule.setViewingAsPlayer(true);
    expect(localStorage.getItem('viewAsPlayer')).toBe('1');
    expect(adminModule.isViewingAsPlayer()).toBe(true);
  });

  it('reads as off when storage is unavailable', () => {
    const real = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('blocked'); },
    });
    // Failing closed here means an admin never gets stuck previewing on a
    // device where storage is blocked.
    expect(adminModule.isViewingAsPlayer()).toBe(false);
    expect(adminModule.isAdmin(theAdmin)).toBe(true);
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: real });
  });
});

describe('statusFor', () => {
  it('defaults to enabled when missing', () => {
    expect(adminModule.statusFor({}, 'golf')).toBe('enabled');
    expect(adminModule.statusFor({ golf: 'test' }, 'golf')).toBe('test');
  });
});

describe('listenGameStatus', () => {
  it('passes through doc data, defaulting to enabled', () => {
    mockOnSnapshot.mockImplementation((_ref, onNext) => {
      onNext({ exists: () => true, data: () => ({ golf: 'disabled' }) });
      return () => {};
    });
    const callback = vi.fn();
    adminModule.listenGameStatus(callback);
    expect(callback).toHaveBeenCalledWith(expect.objectContaining({ golf: 'disabled' }));
  });

  it('returns the default status object when the doc does not exist', () => {
    mockOnSnapshot.mockImplementation((_ref, onNext) => {
      onNext({ exists: () => false });
      return () => {};
    });
    const callback = vi.fn();
    adminModule.listenGameStatus(callback);
    // The PROPERTY, not the literal map: a new game arriving is normal, and a
    // test that has to be edited every time one does is a test that gets
    // edited without being read. What actually matters is that every default
    // is admin-only — a game that shipped visible to everybody by accident is
    // the failure this is guarding against.
    const defaults = callback.mock.calls[0][0];
    expect(Object.keys(defaults).length).toBeGreaterThan(6);
    for (const [game, status] of Object.entries(defaults)) {
      expect(status, `${game} does not default to admin-only`).toBe('test-admin');
    }
  });
});

/**
 * WHAT A DROPPED LISTENER IS ALLOWED TO SAY.
 *
 * Both of these streams have a restrictive fallback — every game defaults to
 * 'test-admin' and the beta list defaults to empty — and they used to send it
 * on ANY error. That made "we could not read this" and "you are not allowed in
 * here" the same value at every call site.
 *
 * It cost a player a Word Hunt round: fifteen seconds in, one dropped listener
 * on a phone, and GameGate was told the game had gone admin-only and navigated
 * them home. The round was not saved anywhere, because it was still being
 * played.
 */
describe('a listener that drops mid-session', () => {
  /** Run the listener, then fire its error handler, and report every value
   *  the caller was given. */
  const afterError = (listen, first) => {
    let onError;
    mockOnSnapshot.mockImplementation((_ref, onNext, onErr) => {
      onError = onErr;
      if (first) onNext(first);
      return () => {};
    });
    const callback = vi.fn();
    listen(callback);
    const before = callback.mock.calls.length;
    onError(new Error('unavailable'));
    return { callback, sentOnError: callback.mock.calls.slice(before) };
  };

  it('DOES NOT RETRACT A GAME STATUS THAT ALREADY ARRIVED', () => {
    const { callback, sentOnError } = afterError(
      adminModule.listenGameStatus,
      { exists: () => true, data: () => ({ dailyWordHunt: 'enabled' }) },
    );
    expect(sentOnError, 'the error overwrote a status that had already arrived')
      .toEqual([]);
    // And what the caller is still holding is the real answer, not the
    // admin-only fallback that would send a player home.
    const last = callback.mock.calls.at(-1)[0];
    expect(last.dailyWordHunt).toBe('enabled');
  });

  it('DOES NOT RETRACT A BETA LIST THAT ALREADY ARRIVED', () => {
    const { callback, sentOnError } = afterError(
      adminModule.listenBetaEmails,
      { exists: () => true, data: () => ({ betaEmails: ['tester@example.com'] }) },
    );
    expect(sentOnError, 'the error emptied a beta list that had already arrived')
      .toEqual([]);
    expect(callback.mock.calls.at(-1)[0]).toEqual(['tester@example.com']);
  });

  it('still answers a COLD failure, so nothing is left with nothing to render', () => {
    // The other half. A caller that has never had an answer must still get
    // one — the conservative one — or GameGate renders null for ever and the
    // games list is a blank screen.
    const status = afterError(adminModule.listenGameStatus, null);
    expect(status.sentOnError).toHaveLength(1);
    expect(status.sentOnError[0][0].dailyWordHunt).toBe('test-admin');

    const beta = afterError(adminModule.listenBetaEmails, null);
    expect(beta.sentOnError).toEqual([[[]]]);
  });
});

describe('setGameStatus', () => {
  it('merges the status for the given game', async () => {
    await adminModule.setGameStatus('fivecrowns', 'test');
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.objectContaining({ _col: 'appConfig', _id: 'games' }),
      { fivecrowns: 'test' },
      { merge: true }
    );
  });
});

/**
 * WHO IS ALLOWED TO ASK isRealAdmin.
 *
 * "View as player" is implemented by overriding isAdmin() itself rather than
 * threading a flag through every screen that asks — so a screen gets the
 * preview for free, and one added later cannot forget to honour it. That design
 * has exactly one hole, and it is this: a screen that asks isRealAdmin instead
 * opts itself out silently.
 *
 * It happened. Turtle Tycoon's test panel — a row of buttons that write states
 * no player can reach — asked isRealAdmin, so it stayed on screen throughout a
 * preview whose entire job is to show what everybody else sees. Nothing about
 * that reads as wrong at the call site; both names are plausible and only one
 * is correct.
 *
 * So the rule is enforced over the source rather than one screen at a time.
 * Two files may ask: this module, which defines both, and the Settings page,
 * where the toggle lives and must stay reachable while the preview is on.
 */
describe('the view-as-player escape hatch', () => {
  const ALLOWED = ['src/utils/social/admin.js', 'src/pages/SettingsPage.jsx'];

  /** Comments stripped first. The fix for this bug left a note at the call
   *  site explaining which of the two names to use and why — the single most
   *  useful place to say it — and a guard that tripped over its own
   *  explanation would teach everybody to delete the explanation. */
  const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');

  it('IS ASKED BY NOBODY EXCEPT THE TOGGLE ITSELF', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const offenders = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') walk(p);
        } else if (/\.jsx?$/.test(e.name)) {
          const rel = p.split(path.sep).join('/');
          if (ALLOWED.includes(rel)) continue;
          if (/\bisRealAdmin\b/.test(code(fs.readFileSync(p, 'utf8')))) offenders.push(rel);
        }
      }
    };
    walk('src');
    expect(offenders, `${offenders.join(', ')} ask isRealAdmin — ask isAdmin, `
      + 'or view-as-player will not hide them').toEqual([]);
  });

  it('and the two that may ask it really do still exist', async () => {
    // Otherwise a rename turns the list above into a rule about nothing, and
    // the case above passes for ever by testing an empty set.
    const fs = await import('fs');
    for (const f of ALLOWED) {
      expect(fs.existsSync(f), `${f} is gone — the allow-list is stale`).toBe(true);
      expect(code(fs.readFileSync(f, 'utf8'))).toMatch(/\bisRealAdmin\b/);
    }
  });

  it('behaves the way the two names promise', () => {
    const admin = { email: 'jacksontuttlemail@gmail.com' };
    adminModule.setViewingAsPlayer(true);
    expect(adminModule.isRealAdmin(admin), 'the toggle would become unreachable').toBe(true);
    expect(adminModule.isAdmin(admin), 'the preview shows admin sections').toBe(false);
    adminModule.setViewingAsPlayer(false);
    expect(adminModule.isAdmin(admin)).toBe(true);
  });
});

/**
 * THE RESET BUTTONS, AS A ROW RATHER THAN ONE AT A TIME.
 *
 * There are six of them now and they were added one per feature over months,
 * each wired by hand: a label, an onClick, a handler, an import, a util. Five
 * links, six times, and nothing in the app notices when one of them is missed
 * — a button pointing at a handler that no longer exists renders perfectly and
 * throws when an admin taps it, in the one panel nobody has automated tests
 * clicking through.
 *
 * So the panel is checked as a set. Two properties, and they are different
 * kinds of thing:
 *
 *   · EVERY reset button is wired end to end. This is the mechanical one.
 *   · The ones that DELETE A WHOLE GAME ask first. This is the human one, and
 *     it is the reason Reset Turtle's confirm spells out what is lost. A
 *     maxed Warfare base is millions of coins of buildings; an admin about to
 *     delete somebody's savings should have been told so before they tapped.
 */
describe('the admin reset buttons', () => {
  const page = () => fs.readFileSync('src/pages/SettingsPage.jsx', 'utf8');

  /** Every "Reset ..." button in the panel, as [label, handler]. */
  const buttons = () => [...page().matchAll(
    /onClick=\{\(\) => (handle\w+)\([^)]*\)\}\s*>\s*(Reset [^<]+?)\s*</g,
  )].map(m => [m[2], m[1]]);

  it('FINDS THEM ALL, so the cases below are not testing an empty set', () => {
    const labels = buttons().map(b => b[0]);
    for (const want of ['Reset Bonus', 'Reset Coins', 'Reset Golf Score',
      'Reset Word Hunt', 'Reset Racer Times', 'Reset Turtle', 'Reset Warfare']) {
      expect(labels, `${want} is not in the admin panel`).toContain(want);
    }
  });

  it('EVERY ONE IS WIRED TO A HANDLER THAT EXISTS', () => {
    const src = page();
    for (const [label, handler] of buttons()) {
      expect(src, `${label} calls ${handler}, which is not defined on the page`)
        .toContain(`const ${handler} = async (`);
    }
  });

  it('EVERY HANDLER CALLS A REAL UTIL, imported', () => {
    // The other end of the wire. A handler whose util import was dropped is a
    // button that throws on tap, and the page still renders.
    const src = page();
    const imported = [...src.matchAll(/import \{([^}]+)\} from ["']\.\.\/utils\/[^"']+["']/g)]
      .flatMap(m => m[1].split(',').map(s => s.trim()));
    for (const [label, handler] of buttons()) {
      const from = src.indexOf(`const ${handler} = async (`);
      const body = src.slice(from, src.indexOf('\n  };', from));
      const called = [...body.matchAll(/\b(admin\w+|reset\w+)\(/g)].map(m => m[1]);
      expect(called.length, `${label}'s handler calls no reset util at all`)
        .toBeGreaterThan(0);
      for (const fn of called) {
        expect(imported, `${label} calls ${fn}, which is not imported`).toContain(fn);
      }
    }
  });

  it('THE ONES THAT DELETE A WHOLE GAME ASK FIRST, and say what is lost', () => {
    const src = page();
    // Both of these throw away months of play and cannot be undone. A daily
    // score reset is a different kind of thing — it gives a replay back — so
    // it is not held to this.
    for (const [handler, mustSay] of [
      ['handleResetTurtle', [/every upgrade/, /coin balance is not touched/]],
      ['handleResetWarfare', [/every building/, /treasury/, /coin balance is not touched/]],
    ]) {
      const from = src.indexOf(`const ${handler} = async (`);
      expect(from, `${handler} is gone`).toBeGreaterThan(-1);
      const body = src.slice(from, src.indexOf('\n  };', from));
      expect(body, `${handler} deletes without asking`).toMatch(/window\.confirm\(/);
      // The confirm must come before the write, or it is a receipt rather
      // than a question.
      expect(body.indexOf('window.confirm('))
        .toBeLessThan(body.search(/\bawait admin\w+\(/));
      for (const phrase of mustSay) {
        expect(body, `${handler} does not say what a reset costs`).toMatch(phrase);
      }
    }
  });

  it('and the whole-game resets are admin-allowed in the rules', () => {
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    const block = (head) => {
      const from = rules.indexOf(head);
      expect(from, `${head} is gone from the rules`).toBeGreaterThan(-1);
      return rules.slice(from, rules.indexOf('\n    }', from));
    };
    expect(block('match /turtles/{ownerUid}')).toContain('allow delete: if isAdminEmail();');
    // Warfare's base is covered by a blanket admin write rather than a delete
    // clause of its own; either spelling is fine, an admin who cannot delete
    // is not.
    expect(block('match /bases/{uid}')).toMatch(/allow (write|delete):[^\n]*isAdminEmail\(\)/);
    expect(block('match /raids/{raidId}')).toMatch(/allow delete:[^\n]*isAdminEmail\(\)/);
  });
});
