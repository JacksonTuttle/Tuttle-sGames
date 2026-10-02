/**
 * revealHeading.test.jsx — the card says how many people actually found it.
 *
 * ── THE REPORT ──────────────────────────────────────────────────────────────
 *
 * "The wording of 'everyone found' isn't always right. Say 3 people are in a
 * lobby and playing word hunt together and only two people find the word, it
 * right now still says everyone found, when in reality only those two found
 * this."
 *
 * Sent with a screenshot of Round 6: the words EVERYONE FOUND, the word RILE,
 * and two faces under it in a room of three. The heading and the faces
 * directly under it contradicted each other, which is the same class of fault
 * as the winner card that named the wrong player — the screen telling a player
 * something its own contents disprove.
 *
 * ── WHY THIS IS A SEPARATE FILE FROM THE BUILDER'S TESTS ────────────────────
 *
 * wordHuntRoom.test.js pins the `everyone` flag and the ordering, which is the
 * half that can be reasoned about. This pins the SENTENCE, because the flag
 * being right is worth nothing if the card keeps printing the old line over
 * it — and the card is the thing that was wrong.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('../../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'a' } } }));
vi.mock('../../../components/PlayerAvatar', () => ({ default: () => <span /> }));

const { default: RevealStage } = await import('../../../pages/games/wordHunt/components/RevealStage');

const nameOf = (uid) => ({ a: 'Jackson', b: 'Brayden', c: 'Lillian' }[uid] || uid);
const show = (step) => render(
  <RevealStage step={step} tallying={false} winners={null} nameOf={nameOf} />,
).container;

const sharedStep = (finders, everyone) => ({
  kind: 'shared', word: 'RILE', points: 200, finders, everyone,
});

describe('the shared-word card', () => {
  it('SAYS "EVERYONE FOUND" ONLY WHEN EVERYONE DID', () => {
    const c = show(sharedStep(['a', 'b', 'c'], true));
    expect(c.textContent).toMatch(/Everyone found/);
    expect(c.textContent).toContain('RILE');
  });

  it('SAYS HOW MANY WHEN IT WAS NOT EVERYONE', () => {
    /**
     * The reported card. Sabotage: hard-code "Everyone found" back and this
     * fails — which is exactly what shipped, because the heading was a
     * constant and only the faces underneath knew the truth.
     */
    const c = show(sharedStep(['a', 'b'], false));
    expect(c.textContent, 'two of three were still called everyone')
      .not.toMatch(/Everyone found/);
    expect(c.textContent, 'the card does not say how many found it')
      .toMatch(/2 of you found/);
  });

  it('AGREES WITH THE FACES IT DRAWS UNDER ITSELF', () => {
    // The giveaway in the screenshot: the heading said everyone and exactly
    // two faces sat beneath it. Whatever the number says, it has to be the
    // number of people shown.
    const c = show(sharedStep(['a', 'b'], false));
    const faces = c.querySelectorAll('.wh-reveal-finders .wh-friends-player');
    expect(faces).toHaveLength(2);
    expect(c.textContent).toMatch(new RegExp(`${faces.length} of you found`));
  });

  it('still shows the word and the points either way', () => {
    // The heading is the only thing that changed; a card that lost its word
    // would be a worse bug than the one being fixed.
    for (const everyone of [true, false]) {
      const c = show(sharedStep(['a', 'b'], everyone));
      expect(c.textContent).toContain('RILE');
      expect(c.textContent).toMatch(/\+200 each/);
    }
  });
});
