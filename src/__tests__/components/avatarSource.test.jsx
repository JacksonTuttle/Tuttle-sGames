/**
 * avatarSource.test.jsx — a profile photo may only come from the moderated
 * document, and this is what keeps that true tomorrow.
 *
 * ── THE HOLE, AND WHY A UNIT TEST CANNOT SEE IT ─────────────────────────────
 *
 * `users/{uid}.photoURL` is moderated: firestore.rules refuses the field to the
 * client and the setProfilePhoto function, running Cloud Vision, is the only
 * thing that can write it.
 *
 * But the browser used to COPY that photo into six other collections as it
 * went — room player entries, chat messages, DM threads, friend requests,
 * tournament and daily-golf and racer scores — and every screen rendered the
 * COPY. Those collections are written by ordinary clients under ordinary rules,
 * so a hand-crafted write put any image at all next to a name in a lobby or on
 * a leaderboard, without the moderated field ever being touched.
 *
 * Nothing about that is visible in a test of any one screen: each of them was
 * doing something perfectly reasonable with the data it had. It is only visible
 * as a property of the whole app — that a photo is rendered from somewhere
 * other than the one place a server decides — so that is what is checked here.
 *
 * If this test fails, the fix is almost never to change the test. It is that a
 * component has started rendering an image it was handed instead of one it
 * looked up.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import fs from 'fs';
import { execSync } from 'child_process';

const mockGetDocs = vi.fn(async () => ({ docs: [] }));
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'users'),
  documentId: vi.fn(() => '__name__'),
  query: vi.fn((...parts) => ({ parts })),
  where: vi.fn((field, op, value) => ({ field, op, value })),
  getDocs: (...args) => mockGetDocs(...args),
}));

const PlayerAvatar = (await import('../../components/PlayerAvatar')).default;
const { primePhoto, _resetPhotoDirectory } =
  await import('../../utils/social/photoDirectory');

beforeEach(() => { mockGetDocs.mockClear(); _resetPhotoDirectory(); });

/**
 * Every tracked source file, comments stripped.
 *
 * STRIPPED because this file's own explanation of the rule contains the very
 * strings it searches for, and an earlier guard in this repo passed for exactly
 * that reason — it was matching a comment about the bug rather than the bug.
 * `git ls-files` rather than the disk, to match repoIntegrity: a file that has
 * not been added is not part of the app yet.
 */
const sources = execSync('git ls-files "src/**/*.jsx" "src/**/*.js"', { encoding: 'utf8' })
  .split('\n').filter(Boolean)
  .filter(f => !f.includes('__tests__'))
  .map(f => ({
    file: f,
    code: fs.readFileSync(f, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1'),
  }));

describe('nothing renders a photo it was handed', () => {
  it('THE ONLY <img> AT A PROFILE PHOTO IS THE ONE IN PlayerAvatar', () => {
    // If a second component starts drawing avatars, it will draw them from
    // whatever object it happens to have — which is a denormalised copy
    // everywhere except the profile screen. One renderer is what makes "photos
    // come from the moderated document" checkable at all.
    const offenders = sources.filter(({ file, code }) =>
      file !== 'src/components/PlayerAvatar.jsx'
      && /<img[^>]*\bsrc=\{[^}]*(photo|avatar|Photo|Avatar)/.test(code));
    expect(offenders.map(o => o.file),
      'a component other than PlayerAvatar is rendering a profile photo').toEqual([]);
  });

  it('NO COMPONENT IS PASSED A PHOTO AS A PROP', () => {
    // `photoURL={...}` on any element means someone is carrying an image
    // through the tree again, and the value will have come from a room or a
    // leaderboard row rather than from users/{uid}.
    const offenders = sources.filter(({ code }) => /\sphotoURL=\{/.test(code));
    expect(offenders.map(o => o.file),
      'a photo is being passed down as a prop instead of looked up by uid')
      .toEqual([]);
  });

  it('and PlayerAvatar has no prop that could accept one', () => {
    const src = fs.readFileSync('src/components/PlayerAvatar.jsx', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const signature = /export default function PlayerAvatar\(\{([^}]*)\}/.exec(src)?.[1];
    expect(signature, 'PlayerAvatar no longer has the expected signature').toBeTruthy();
    expect(signature, 'PlayerAvatar took back a prop that hands it an image')
      .not.toMatch(/photo|src|url/i);
    expect(signature).toMatch(/\buid\b/);
  });
});

describe('what PlayerAvatar actually draws', () => {
  it('DRAWS THE PHOTO FROM THE DIRECTORY, NOT ONE IT WAS GIVEN', async () => {
    // The behavioural half of the rule above. Handed a photo directly — the way
    // every caller used to — it must ignore it.
    primePhoto('alice', 'data:image/jpeg;base64,LOOKED-UP');
    render(
      <PlayerAvatar uid="alice" name="Alice" photoURL="data:image/jpeg;base64,HANDED-IN" />,
    );
    const img = screen.getByRole('img');
    expect(img.getAttribute('src'),
      'an image passed as a prop was rendered, bypassing the moderated field')
      .toBe('data:image/jpeg;base64,LOOKED-UP');
  });

  it('shows initials while the lookup is still out', () => {
    // Not a blank and not a spinner: a leaderboard of twenty spinners for the
    // half-second before the batch returns is worse than the letters it would
    // show anyway for everyone without a picture.
    render(<PlayerAvatar uid="nobody" name="Zoe Smith" />);
    expect(screen.queryByRole('img')).toBe(null);
    expect(screen.getByText('Z')).toBeTruthy();
  });

  it('prefers an AI emoji to initials when there is no photo', () => {
    render(<PlayerAvatar name="AI" emoji="🤖" />);
    expect(screen.getByText('🤖')).toBeTruthy();
  });

  it('looks nothing up for a seat with no uid, and does not crash', () => {
    render(<PlayerAvatar name="AI 1" emoji="🤖" />);
    expect(mockGetDocs, 'an AI seat triggered a profile lookup').not.toHaveBeenCalled();
  });

  it('still wraps an equipped frame around the avatar rather than bordering it', () => {
    // A border would eat into the avatar's own size and shift every layout that
    // sizes these; the frame is drawn outside it.
    primePhoto('bo', 'data:image/jpeg;base64,BBB');
    const { container } = render(<PlayerAvatar uid="bo" name="Bo" frame="gold" />);
    expect(container.querySelector('.pa-frame.pa-gold')).toBeTruthy();
    expect(container.querySelector('.pa-frame > img')).toBeTruthy();
  });

  it('AND NO PHOTO IS COPIED INTO ANOTHER COLLECTION IN THE FIRST PLACE', () => {
    /**
     * The other half of the same property, and the one that stops the hole
     * being re-openable rather than merely unused.
     *
     * The test above says no component RENDERS a handed-in photo. This says
     * none is WRITTEN either — the browser used to copy users/{uid}.photoURL
     * onto room player entries, friend requests and every leaderboard row, all
     * of which are written by ordinary clients under ordinary rules. Nothing
     * read those copies any more, but they were still there: a full base64
     * data URI on every score row, and a loaded gun for the next screen that
     * decided to render one.
     *
     * Scoped to `photoURL:` as an object KEY being written, which is what a
     * denormalised copy looks like. Reading the field off a users/{uid}
     * profile is fine and is how the moderated path works.
     */
    const files = execSync('git ls-files "src/**/*.js" "src/**/*.jsx"',
      { encoding: 'utf8' }).split('\n').filter(Boolean)
      .filter(f => !f.includes('__tests__'))
      // The moderated path itself, the directory that caches it, and the hooks
      // that read it are the legitimate owners of the field.
      .filter(f => !/profilePhoto\.js|photoModeration\.js|photoDirectory\.js|useMyPhotoURL|useTrustedPhoto/.test(f));

    const offenders = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const line of src.split('\n')) {
        if (/^\s*(\/\/|\*)/.test(line)) continue;
        // `photoURL: <something>` — writing the field into an object literal.
        if (/\bphotoURL:\s*[^,\n]/.test(line)) offenders.push(`${f}: ${line.trim().slice(0, 80)}`);
      }
    }

    /**
     * MyStatsPage is the one allowed writer: it builds an in-memory profile
     * object out of users/{uid} to hand to a component, and passes a compared
     * friend's photo through router state. Neither ever reaches Firestore.
     */
    const allowed = offenders.filter(o => o.startsWith('src/pages/MyStatsPage.jsx'));
    const real = offenders.filter(o => !allowed.includes(o));

    expect(real, 'a profile photo is being copied into another document again:\n  '
      + real.join('\n  ')).toEqual([]);
  });
});
