/**
 * joinEntryPoint.test.jsx — there is exactly one Join a Game.
 *
 * Three separate join buttons meant a friend saying "join my game, code
 * ABC123" left you picking the game yourself, and picking wrong just said
 * "Room not found" — the code was fine, the door was. This guards the fix:
 * one entry point on the Games page, and nothing that quietly re-adds a
 * per-game one next to it.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { GAME_INFO } from '../../utils/gameInfo';

const gamesPage = fs.readFileSync('src/pages/GamesPage.jsx', 'utf8');
const app = fs.readFileSync('src/App.jsx', 'utf8');
const joinAny = fs.readFileSync('src/pages/games/JoinAnyGame.jsx', 'utf8');

describe('the Games page', () => {
  it('sends players to the shared join screen', () => {
    expect(gamesPage).toContain("navigate('/join-game')");
  });

  it('offers no per-game join button', () => {
    const perGame = Object.values(GAME_INFO)
      .map(i => `${i.route}/join`)
      .filter(route => gamesPage.includes(route));
    expect(perGame, `per-game join buttons are back: ${perGame.join(', ')}`).toEqual([]);
  });
});

describe('the join route', () => {
  it('is registered and signed-in only', () => {
    expect(app).toContain('path="/join-game"');
    expect(app).toContain('<JoinAnyGame />');
    // Sits inside ProtectedRoute — joining writes you into the players array.
    const protectedStart = app.indexOf('<ProtectedRoute />');
    expect(protectedStart).toBeGreaterThan(-1);
    expect(app.indexOf('path="/join-game"')).toBeGreaterThan(protectedStart);
  });

  it('keeps the old per-game join routes alive for links already sent', () => {
    /**
     * These three are NAMED rather than derived from GAME_INFO, and the
     * difference is the whole point of the test.
     *
     * What it protects is history: /golf/join, /fivecrowns/join and
     * /grand-prix/join are screens that existed before the shared /join-game
     * screen replaced them, and codes were shared as those URLs. Deleting one
     * 404s a link somebody's cousin still has in a text message.
     *
     * GAME_INFO is not that list. It is the room/lobby wiring — collection,
     * lobby route, invite label — and it grows every time a game gains rooms.
     * Deriving from it read as "every room game must have a per-game join
     * screen", which is the opposite of the rule this repo settled on: the
     * shared join screen is the ONLY way in, and a new room game should not be
     * adding a fourth door. Word Hunt's friends rooms tripped exactly that —
     * registering them for invites demanded a legacy route for a mode that has
     * no legacy, for links that have never existed.
     */
    for (const route of ['/golf/join', '/fivecrowns/join', '/grand-prix/join']) {
      expect(app, `${route} went missing — old shared links now 404`)
        .toContain(`path="${route}"`);
    }
  });

  it('checks the game is switched on before adding you to the room', () => {
    // Without this, joining a disabled game would write you into the room and
    // then bounce you home from its GameGate with nothing said.
    expect(joinAny).toContain('gameAvailable');
    expect(joinAny).toContain('HIDDEN_FOR_NON_ADMIN');
  });
});

/**
 * The friend profile card's friends list.
 *
 * It renders every one of their friends inline, so opening someone with 25
 * of them buried the Message / Compare / Remove buttons — the reason the
 * card exists — under a long scroll. It's collapsed now, with the heading
 * as the control.
 */
describe('the friend profile card', () => {
  const modal = fs.readFileSync('src/components/FriendProfileModal.jsx', 'utf8');
  const page = fs.readFileSync('src/pages/FriendsPage.jsx', 'utf8');
  const css = fs.readFileSync('src/pages/css/FriendsPage.css', 'utf8');

  it('starts with the friends list collapsed', () => {
    expect(modal).toContain('useState(false)');
    expect(modal).toContain('friendsOpen');
  });

  it('renders no rows at all while collapsed, not just hidden ones', () => {
    // display:none would still build 25 rows and 25 avatars per open.
    expect(modal).toContain('{!friendsOpen ? null :');
  });

  it('opens from a real button, not a tappable heading', () => {
    // A dim heading strip with a chevron at the far edge was hard to hit on
    // a phone — this is thumb-sized like the other actions on the card.
    expect(modal).toContain('className="golf-btn friend-friends-toggle"');
    expect(modal).toContain('aria-expanded={friendsOpen}');
    expect(modal).toMatch(/ChevronUp|ChevronDown/);
  });

  it('says whose friends, and which way the button goes', () => {
    expect(modal).toContain("{friendsOpen ? 'Hide' : 'View'}");
    expect(modal).toContain("{first}'s Friends");
  });

  it('still counts them once they have loaded', () => {
    expect(modal).toMatch(/!loadError && mutualFriends !== null \? ` \(\$\{mutualFriends\.length\}\)`/);
  });

  it('keeps the actions the card is for below it', () => {
    expect(modal).toContain('friend-modal-actions');
    expect(modal.indexOf('friend-friends-toggle'))
      .toBeLessThan(modal.indexOf('friend-modal-actions'));
  });

  it('collapses again for the next person', () => {
    // Without a key the modal keeps its state across friends, so one expand
    // would leave every subsequent card open.
    expect(page).toContain('key={viewedFriend.uid}');
  });

  it('styles the toggle as a heading, not another button', () => {
    expect(css).toContain('.friend-friends-toggle');
  });
});
