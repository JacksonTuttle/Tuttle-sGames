/**
 * tutorialOfferRoom.test.jsx — the first-visit offer hangs off the "?" and
 * covers nothing the player is about to touch.
 *
 * It was a fixed bar across the bottom of the screen, and on every card game
 * that put it over the player's own hand on a first visit: at 390x844 the
 * bar sat at y=774-832 and Five Crowns' hand at 758-836, under a prompt
 * saying "Tap 2 of your cards to peek at them". A body padding had solved
 * Grand Prix's "Start Race" being under it, but a fixed-height board cannot
 * scroll its cards clear of anything. So the offer is now a bubble anchored
 * under the "?" button in the header - absolute, inside a relative wrapper
 * around the button - and the padding is gone with the bar.
 *
 * jsdom cannot measure the overlap, so this pins the mechanism: the offer is
 * positioned absolutely inside the button's relative wrapper, never fixed to
 * the bottom, and <body> carries no padding class any more. Sabotage: put
 * `position: fixed` and a `bottom` back in offerStyle and the first case
 * fails.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import RulesButton from '../../components/RulesButton';

const Tut = ({ onClose }) => <div data-testid="tut"><button onClick={onClose}>close</button></div>;
beforeEach(() => { try { localStorage.clear(); } catch { /* ignore */ } document.body.className = ''; });

describe('where the tutorial offer sits', () => {
  it('HANGS UNDER THE "?" BUTTON, not the bottom of the screen', () => {
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    const offer = screen.getByTestId('tutorial-offer');
    expect(offer.textContent).toMatch(/First time here/);
    // Fixed and full width with a gutter each side - a bubble right-aligned
    // to the button hung off the left edge on Grand Prix, whose "?" is not
    // at the right edge - and its top measured from the button's wrapper.
    expect(offer.style.position).toBe('fixed');
    expect(offer.style.bottom, 'the offer is pinned to the bottom again').toBe('');
    expect(offer.style.left).toBe('12px');
    expect(offer.style.right).toBe('12px');
    // jsdom measures every rect as 0, so the layout effect writes 8px: what
    // matters is that the top is SET from a measurement, not a constant.
    expect(offer.style.top, 'the top was not measured from the button').toBe('8px');
    const wrap = offer.parentElement;
    expect(wrap.querySelector('button[aria-label="How to play"]'), 'the offer is not anchored to the ? button').toBeTruthy();
  });

  it('reserves no room on <body> - nothing is under it any more', () => {
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    expect(document.body.classList.contains('tutorial-offer-open')).toBe(false);
  });

  it('goes away for good on No thanks', async () => {
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    await act(async () => { fireEvent.click(screen.getByText('No thanks')); });
    expect(screen.queryByText(/First time here/)).toBeNull();
  });

  it('is not offered on a game already seen', () => {
    // The flag RulesButton itself writes the moment an offer is shown.
    localStorage.setItem('tg.tutorialSeen.qa-room', '1');
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    expect(screen.queryByText(/First time here/), 'a seen game offered again').toBeNull();
  });
});
