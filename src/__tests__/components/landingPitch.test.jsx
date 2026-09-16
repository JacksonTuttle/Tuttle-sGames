/**
 * landingPitch.test.jsx — the sign-in screen answers the ad before it asks
 * for anything.
 *
 * The stranger walk-through for the ads campaign (marketing/ads) found that
 * a click landed on a login form that said nothing about the games and put
 * "Play as guest" below the fold. Three things are pinned: the pitch line
 * and the game chips are on the screen; the guest button comes BEFORE the
 * email box in the page; and no chip names the casino, because the ads may
 * not and the landing page is what their reviewer reads.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-router-dom', async (io) => ({ ...(await io()), useNavigate: () => () => {} }));
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/auth', () => ({
  setPersistence: vi.fn(async () => {}),
  browserLocalPersistence: { type: 'LOCAL' },
  browserSessionPersistence: { type: 'SESSION' },
  signInWithEmailAndPassword: vi.fn(),
  onAuthStateChanged: () => () => {},
}));
vi.mock('../../utils/social/guest', () => ({ signInAsGuest: vi.fn(), isGuestModeDisabled: () => false }));
vi.mock('../../utils/social/authProviders', async (io) => ({
  ...(await io()), signInWithProvider: vi.fn(), completeRedirectSignIn: async () => ({ user: null, error: null }),
}));

const { default: Login } = await import('../../pages/auth/Login');

const draw = async () => {
  const out = render(<MemoryRouter><Login /></MemoryRouter>);
  await act(async () => {});
  return out;
};

describe('the landing page', () => {
  it('SAYS WHAT THE GAMES ARE, in the share image\'s words, with a chip per game', async () => {
    await draw();
    expect(screen.getByText(/A dozen free games\. One coin balance\. Play against your friends\./)).toBeTruthy();
    const chips = [...screen.getByLabelText('Games').querySelectorAll('li')].map(li => li.textContent);
    expect(chips).toEqual(['3D Mini Golf', 'Word Hunt', 'Racing', 'Turtle Warfare', 'Idle Tycoon', 'Card Games']);
  });

  it('PUTS PLAY AS GUEST BEFORE THE SIGN-IN FORM, not under it', async () => {
    const { container } = await draw();
    const guest = screen.getByRole('button', { name: /play as guest/i });
    const email = container.querySelector('input[placeholder="email@example.com"]');
    expect(email).toBeTruthy();
    // DOCUMENT_POSITION_FOLLOWING: the email box comes after the guest button.
    expect(guest.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING, 'the guest button is still below the form').toBeTruthy();
    expect(screen.getByText(/Mini golf, Word Hunt, the card games and Grand Prix/)).toBeTruthy();
  });

  it('names no casino game on the landing page', async () => {
    const { container } = await draw();
    expect(container.textContent).not.toMatch(/casino|blackjack|slots|roulette|craps/i);
  });

  it('still signs people in: the email, password and sign-in button are all there', async () => {
    const { container } = await draw();
    expect(container.querySelector('input[placeholder="email@example.com"]')).toBeTruthy();
    expect(container.querySelector('input[placeholder="Enter Password"]')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeTruthy();
  });
});
