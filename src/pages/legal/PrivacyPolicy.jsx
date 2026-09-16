import { useBackOrHome } from '../../hooks/useBackOrHome';
import '../css/SettingsPage.css';
import './Legal.css';

/**
 * The privacy policy.
 *
 * WRITTEN TO BE TRUE RATHER THAN TO BE SAFE. Every claim here is one somebody
 * could check against the code, and the checkable ones ARE checked:
 * accountDeletion.test.js compares the list of collections named below against
 * the list utils/account/deleteAccount.js actually clears, and
 * privacyDrift.test.js reads the facts below out of the code that makes them
 * true — the backup retention, the App Check key, the Vision import, the room
 * chat rules — so the policy cannot quietly stop describing what the app does.
 *
 * ── WHY THAT SECOND TEST EXISTS ─────────────────────────────────────────────
 *
 * Because it did quietly stop. The first version of this page was written on
 * 27 August 2026 and was true that day. Within three weeks the app had grown
 * a reCAPTCHA script on every visit (App Check), a machine check on every
 * profile photo (Cloud Vision) with an admin gallery behind it, a sign-up
 * email, a stored play-time total, room chat that account deletion does not
 * touch, a "Remember me" box that keeps the address on the device, a daily
 * player count committed to the repository, and — the one that matters most —
 * a DAILY BACKUP, while the page still said "no third-party scripts at all"
 * and "no backup to restore from". Seven of those were harmless drift. The
 * backup one turned "deletion is immediate and final" into a claim that was
 * false for thirty days. Nothing in the suite noticed, because nothing read
 * the page against the code. Now something does.
 *
 * The date is the last time the text changed and is bumped by hand — a policy
 * that claims to have been reviewed today because it re-rendered today is a lie
 * with a timestamp on it.
 */
export const LAST_UPDATED = '16 September 2026';

export default function PrivacyPolicy() {
  // Not navigate(-1) directly: these two are opened in a NEW TAB from the
  // sign-up screen, where there is no history to go back to. See the hook.
  const goBack = useBackOrHome();
  return (
    <div className="settings-container settings-standalone legal-page">
      <div className="settings-content">
        <button aria-label="Back" className="golf-back-btn" onClick={goBack}>
          &#8592;
        </button>
        <h1 className="settings-title">Privacy Policy</h1>
        <p className="legal-updated">Last updated {LAST_UPDATED}</p>

        <p>
          TuttlesGames is a small games site run by one person. It is not a
          business, it sells nothing, and it has no advertising. This policy
          describes everything it stores about you, which is less than you might
          expect and all of which you can delete yourself.
        </p>

        <h2>Playing as a guest</h2>
        <p>
          You can play without an account. A guest session is a temporary
          anonymous sign-in with no email address: the site stores a made-up
          name and a flag saying the session is a guest, and nothing else. A
          guest earns no coins, keeps no scores, is not counted in the daily
          player count, and cannot be added as a friend or messaged. The
          session ends when you sign out, and nothing from it is kept &mdash;
          there is no account to delete.
        </p>

        <h2>What it stores</h2>
        <p>When you make an account, it keeps:</p>
        <ul>
          <li>
            <strong>Your display name and profile photo</strong>, as you set
            them, or as they come from Google if you sign in that way. A photo
            you upload is checked by a machine (Google Cloud Vision) for adult
            content before it is saved, and the site&rsquo;s admin can see every
            profile photo in one place, so a picture the machine missed does not
            stay up.
          </li>
          <li>
            <strong>Your email address</strong>, held by Firebase
            Authentication so you can sign back in. The games themselves never
            display it. It is used to send you a code when you sign up and a
            link if you reset your password, and for nothing else: no
            newsletters, no marketing.
          </li>
          <li>
            <strong>What you have played</strong> — scores, times, coins, your
            turtle, your base, your friends list, your messages to friends,
            your total play time, and a heartbeat that records when you were
            last seen so friends can tell whether you are online.
          </li>
          <li>
            <strong>What you say in a game room.</strong> Chat in a golf, Five
            Crowns, Grand Prix or Word Hunt room, or at the blackjack table, is
            stored with the room or table and visible to everyone in it. It goes away when the room does, not when you
            delete your account.
          </li>
          <li>
            <strong>A custom name tag</strong>, if you buy one: the text you
            chose and your name, held for the site&rsquo;s admin to approve
            before other players see it.
          </li>
          <li>
            <strong>Who you have blocked.</strong> A block is stored under your
            account and is readable by nobody else, not even the person you
            blocked. It stops friend requests, game invites and messages
            between the two of you in both directions.
          </li>
          <li>
            <strong>Reports you make.</strong> Reporting another player&rsquo;s
            photo or name records who reported whom, the reason you gave, and
            when. Only the site&rsquo;s admin can read a report, and the
            player reported is never told who reported them.
          </li>
          <li>
            <strong>Errors the app hits</strong> — the message, where in the app
            it happened, which build you were on, and your user id, so a fault
            that affects one person can be told apart from one affecting
            everybody. Room codes are stripped out before an error is recorded.
          </li>
        </ul>
        <p>
          &ldquo;Remember me&rdquo; on the sign-in screen keeps your email
          address on your own device so it is filled in next time. It never
          leaves the device, and unticking the box removes it.
        </p>

        <h2>What it does not do</h2>
        <ul>
          <li>No advertising, and no advertising identifiers.</li>
          <li>No analytics or tracking service.</li>
          <li>
            One script from outside the site, Google&rsquo;s reCAPTCHA
            Enterprise, runs on every visit. It exists to prove that the real
            app, and not a script pretending to be it, is the one talking to
            the database. It is not used to identify or track you.
          </li>
          <li>Nothing is sold, rented or shared with anyone.</li>
          <li>
            No location, no contacts, no camera, no microphone. The app never
            asks for them because it never uses them.
          </li>
          <li>
            One number a day, the count of people who played, is written into
            the site&rsquo;s source code repository. It is a count and nothing
            else.
          </li>
        </ul>

        <h2>Who can see it</h2>
        <p>
          Other players see what you would expect them to see: your display
          name, your photo, your scores on the leaderboards you have played, and
          whether you are online. Friends can see your stats and your messages
          to them. Nobody can see your email address.
        </p>
        <p>
          The site is built on Google Firebase, which stores the data and
          handles sign-in. Google&rsquo;s own privacy terms apply to that, and
          to the photo check and the reCAPTCHA script above; nothing else is
          involved. Three small pieces of code run on Google&rsquo;s servers
          rather than in your browser: two send and check the sign-up code,
          and one draws the big slots jackpot. None of them keeps anything
          about you beyond the coins it pays, which appear in your coin
          history like any other win.
        </p>

        <h2>Deleting your account</h2>
        <p>
          <strong>Settings → Delete Account.</strong> It removes your profile,
          your friend code, your friendships, your friend requests and game
          invites, your direct messages and their contents, your turtle, your
          base, your recorded errors, your coin history, your shop listings, your
          block list, and your rows on every leaderboard — daily and weekly golf, tournaments,
          time trials, personal bests, the day&rsquo;s ghost lap, and word hunt.
          Then it deletes the sign-in itself.
        </p>
        <p>
          It is immediate and it cannot be undone. There is no grace period,
          and nobody can restore the account for you.
        </p>
        <p>
          Four things can outlive it, and all four are worth stating plainly.
          A message you sent to a friend also exists in that friend&rsquo;s copy
          of the conversation until the conversation is deleted from their side.
          Chat in a game room stays with the room until the room is gone. A
          report you made about another player, and a custom name tag you
          bought, are not removed &mdash; the report because it is about
          someone else, the tag because its text is reserved &mdash; though
          neither can be traced back to a profile that no longer exists. And
          the database is backed up once a day, so a copy of your data exists in
          those backups for up to 30 days after you delete it, after which it is
          gone from there too. Backups exist to survive a disaster, and are not
          used for anything else.
        </p>

        <h2>Children</h2>
        <p>
          The games are family-friendly and the coins are play money that cannot
          be bought or cashed out. The site is not directed at children under 13
          and does not knowingly collect anything from them.
        </p>

        <h2>Getting in touch</h2>
        <p>
          Questions, or a request to remove something, go to{' '}
          <a href="mailto:tuttlesgames@gmail.com">tuttlesgames@gmail.com</a>.
        </p>
      </div>
    </div>
  );
}
