import { useBackOrHome } from '../../hooks/useBackOrHome';
import '../css/SettingsPage.css';
import './Legal.css';

/**
 * The privacy policy.
 *
 * WRITTEN TO BE TRUE RATHER THAN TO BE SAFE. Every claim here is one somebody
 * could check against the code, and two of them are checked automatically:
 * accountDeletion.test.js compares the list of collections named below against
 * the list utils/account/deleteAccount.js actually clears, so the policy cannot
 * quietly stop describing what the app does.
 *
 * The date is the last time the text changed and is bumped by hand — a policy
 * that claims to have been reviewed today because it re-rendered today is a lie
 * with a timestamp on it.
 */
export const LAST_UPDATED = '27 August 2026';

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

        <h2>What it stores</h2>
        <p>When you make an account, it keeps:</p>
        <ul>
          <li>
            <strong>Your display name and profile photo</strong>, as you set
            them, or as they come from Google if you sign in that way.
          </li>
          <li>
            <strong>Your email address</strong>, held by Firebase
            Authentication so you can sign back in. The games themselves never
            display it.
          </li>
          <li>
            <strong>What you have played</strong> — scores, times, coins, your
            turtle, your base, your friends list, and your messages to friends.
          </li>
          <li>
            <strong>Errors the app hits</strong> — the message, where in the app
            it happened, which build you were on, and your user id, so a fault
            that affects one person can be told apart from one affecting
            everybody. Room codes are stripped out before an error is recorded.
          </li>
        </ul>

        <h2>What it does not do</h2>
        <ul>
          <li>No advertising, and no advertising identifiers.</li>
          <li>No analytics or tracking service. No third-party scripts at all.</li>
          <li>Nothing is sold, rented or shared with anyone.</li>
          <li>
            No location, no contacts, no camera, no microphone. The app never
            asks for them because it never uses them.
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
          handles sign-in. Google's own privacy terms apply to that; nothing
          else is involved.
        </p>

        <h2>Deleting your account</h2>
        <p>
          <strong>Settings → Delete Account.</strong> It removes your profile,
          your friend code, your friendships, your friend requests and game
          invites, your direct messages and their contents, your turtle, your
          base, your recorded errors, your coin history, your shop listings, and
          your rows on every leaderboard — daily and weekly golf, tournaments,
          time trials, personal bests, the day&rsquo;s ghost lap, and word hunt.
          Then it deletes the sign-in itself.
        </p>
        <p>
          It is immediate and it cannot be undone. There is no grace period and
          no backup to restore from, because there is no server holding one.
        </p>
        <p>
          Two things can outlive it, and both are worth stating plainly. A
          message you sent to a friend also exists in that friend&rsquo;s copy of
          the conversation until the conversation is deleted from their side.
          And a leaderboard someone else has open may keep showing a stale row
          until they reload.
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
