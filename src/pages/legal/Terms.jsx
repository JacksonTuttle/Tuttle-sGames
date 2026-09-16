import { useBackOrHome } from '../../hooks/useBackOrHome';
import '../css/SettingsPage.css';
import './Legal.css';

/**
 * The terms of use.
 *
 * Short on purpose. Nobody reads a wall of clauses, and most of what a long
 * one would say does not apply to a free game with no purchases, no ads and no
 * business behind it. What IS worth saying clearly is the coin question — that
 * they are play money with no value — because that is the one thing a player
 * could otherwise reasonably misunderstand.
 */
export const LAST_UPDATED = '16 September 2026';

export default function Terms() {
  // Not navigate(-1) directly: these two are opened in a NEW TAB from the
  // sign-up screen, where there is no history to go back to. See the hook.
  const goBack = useBackOrHome();
  return (
    <div className="settings-container settings-standalone legal-page">
      <div className="settings-content">
        <button aria-label="Back" className="golf-back-btn" onClick={goBack}>
          &#8592;
        </button>
        <h1 className="settings-title">Terms of Use</h1>
        <p className="legal-updated">Last updated {LAST_UPDATED}</p>

        <p>
          TuttlesGames is a free collection of games run by one person as a
          hobby. Using it means agreeing to the following, which is short
          because there is not much to it.
        </p>

        <h2>Your account</h2>
        <p>
          You must be 13 or older to make an account. Keep your sign-in to
          yourself, and be the person you say you are. Accounts that harass
          other players, cheat, or try to break the games for everybody else
          can be removed. You can delete your own account at any time in
          Settings.
        </p>
        <p>
          You can also play as a guest, without an account. A guest session is
          temporary: it earns nothing, keeps nothing, and ends when you sign
          out. Guests can play the games for fun and join a friend&rsquo;s
          room; everything that is saved &mdash; coins, scores, leaderboards,
          challenges, the shop, friends &mdash; needs an account.
        </p>

        <h2>Coins are not money</h2>
        <p>
          Every coin, prize and payout in these games is <strong>play money</strong>.
          It cannot be bought, sold, exchanged, withdrawn or converted into
          anything, and it has no value outside the games. The casino games are
          played with it for the same reason a board game has paper money: there
          is nothing real at stake, and there is no way to stake anything real.
        </p>
        <p>
          Balances can be corrected. If a bug pays out coins that were not
          earned, they may be taken back, and an account made to exploit one may
          be reset. There are no purchases and no advertising, and there never
          will be a way to buy coins.
        </p>

        <h2>What you post</h2>
        <p>
          You are responsible for your display name, your profile photo, a
          custom name tag you buy, and anything you send in chat or messages.
          Keep it civil. Content that is abusive, hateful, obscene, or somebody
          else&rsquo;s to publish may be removed along with the account that
          posted it. Profile photos are checked by a machine before they are
          shown, custom tags are approved by a person before they are shown,
          and any player can block another or report a photo or name from the
          avatar itself.
        </p>

        <h2>No promises about uptime</h2>
        <p>
          This is a hobby project provided as-is. It may be down, lose data, or
          change without notice, and there is no warranty and no liability for
          anything that happens as a result. Play accordingly: nothing here is
          worth anything.
        </p>

        <h2>Changes</h2>
        <p>
          These terms may change. The date at the top says when they last did.
        </p>

        <h2>Getting in touch</h2>
        <p>
          <a href="mailto:tuttlesgames@gmail.com">tuttlesgames@gmail.com</a>.
        </p>
      </div>
    </div>
  );
}
