/**
 * privacyDrift.test.js — the privacy policy still describes what the app does.
 *
 * The policy is written to be true, and "true" has a shelf life. Its first
 * version (27 August 2026) said "no third-party scripts at all" and "no backup
 * to restore from"; within three weeks the app loaded reCAPTCHA on every visit
 * and backed the database up every night, and the page said neither, because
 * the page is prose and nothing in the suite read it. accountDeletion.test.js
 * already pins the deletion list to the deletion code. This pins the rest of
 * the page to the code that makes each claim true or false:
 *
 *   - the backup retention figure is READ OUT OF the backup script, so a change
 *     to keepDays fails here until the page says the new number;
 *   - each outside service (reCAPTCHA, Cloud Vision, the email sender) must be
 *     named on the page for as long as the code that calls it exists;
 *   - room chat, play time, "Remember me" and the daily count likewise.
 *
 * Each check is conditional on the code being there, so removing a feature
 * removes its obligation rather than failing the build — the page then has a
 * stale sentence, which is a smaller lie than a missing one, and the test for
 * the next version can be tightened when that happens.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

const read = (p) => fs.readFileSync(p, 'utf8');
// Comments stripped first: the file's header quotes the OLD wording ("no
// backup to restore from") to explain why this test exists, and the negative
// checks below must read what a player sees, not what the developer wrote
// about it.
const policy = read('src/pages/legal/PrivacyPolicy.jsx')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  .toLowerCase().replace(/\s+/g, ' ');

describe('the privacy policy has not drifted from the code', () => {
  it('states the backup retention as the backup script has it', () => {
    const m = /keepDays:\s*(\d+)/.exec(read('scripts/firestoreBackup.mjs'));
    expect(m, 'firestoreBackup.mjs no longer has a keepDays — update this test and the page').toBeTruthy();
    expect(policy, `backups are kept ${m[1]} days and the page does not say so`)
      .toContain(`${m[1]} days`);
    expect(policy, 'the page still claims there is no backup').not.toMatch(/no backup/);
  });

  it('admits the reCAPTCHA script while App Check has a site key', () => {
    const key = /SITE_KEY\s*=\s*'([^']*)'/.exec(read('src/utils/appCheck.js'))?.[1] || '';
    if (!key) return;
    // Not just the word: the first sabotage of this test deleted the bullet
    // that explains the script and passed on a passing mention of "the
    // reCAPTCHA script above" two sections later. The page has to say it runs
    // on every visit, which is the fact a player would want to know.
    expect(policy).toMatch(/recaptcha enterprise, runs on every visit/);
    expect(policy, '"no third-party scripts" is false while reCAPTCHA loads').not.toMatch(/no third-party scripts/);
  });

  it('names Cloud Vision while photos are sent to it', () => {
    if (!read('functions/index.js').includes('@google-cloud/vision')) return;
    expect(policy).toContain('cloud vision');
  });

  it('says email is sent while the sign-up code goes out by email', () => {
    if (!read('functions/index.js').includes('nodemailer')) return;
    expect(policy).toContain('code when you sign up');
  });

  it('says room chat survives account deletion while rooms have chat', () => {
    const rules = read('firestore.rules');
    if (!/match \/\w+\/\{roomId\}\/chat\//.test(rules)) return;
    expect(policy).toContain('chat in a game room');
    expect(policy).toMatch(/not when you delete your account/);
  });

  it('describes guests, blocks, reports, custom tags and the jackpot draw while each exists', () => {
    // Each of these was added after the page's first version and none was
    // on it: a guest session (what it stores, that it is not an account), a
    // block (readable by nobody else), a report (who reported whom, admin
    // only), a bought name tag (held for approval, survives deletion), and
    // the one Cloud Function a payout consults.
    if (fs.existsSync('src/utils/social/guest.js')) {
      expect(policy).toMatch(/playing as a guest/);
      expect(policy).toMatch(/no account to delete/);
    }
    if (fs.existsSync('src/utils/social/blocks.js') || /match \/blocks\//.test(read('firestore.rules'))) {
      expect(policy).toMatch(/who you have blocked/);
      expect(policy).toMatch(/readable by nobody else/);
    }
    if (fs.existsSync('src/utils/social/photoReports.js')) {
      expect(policy).toMatch(/reports you make/);
      expect(policy).toMatch(/who reported whom/);
    }
    if (fs.existsSync('src/utils/economy/customTag.js')) {
      expect(policy).toMatch(/custom name tag/);
    }
    if (read('functions/index.js').includes('rollSlotsJackpot')) {
      expect(policy).toMatch(/slots jackpot/);
    }
  });

  it('mentions play time, the presence heartbeat, "Remember me" and the daily count', () => {
    if (fs.existsSync('src/utils/playtime.js')) expect(policy).toContain('play time');
    if (fs.existsSync('src/hooks/usePresence.js')) expect(policy).toContain('last seen');
    if (fs.existsSync('src/utils/auth/rememberMe.js')) expect(policy).toContain('remember me');
    if (fs.existsSync('.github/workflows/daily-users.yml')) expect(policy).toContain('count of people who played');
  });
});
