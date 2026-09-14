/**
 * tutorialOfferRoom.test.jsx — the first-visit offer leaves room for the page
 * under it.
 *
 * The offer ("First time here? Have a quick walk-through") is a fixed bar at
 * the bottom of the screen. Nothing reserved space for it, so on a screen whose
 * main button is the last thing on the page — Grand Prix's Start Race — a
 * first-time visitor at phone height found that button half under the bar and
 * could not scroll it clear. Found by the site QA pass in a 390px screenshot.
 *
 * jsdom cannot measure the overlap, so this pins the mechanism: while the offer
 * shows, <body> carries the class index.css pads for, and the class goes with
 * the offer. Sabotage: remove the classList.add in RulesButton and the first
 * case fails.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import RulesButton from '../../components/RulesButton';

const Tut = ({ onClose }) => <div data-testid="tut"><button onClick={onClose}>close</button></div>;
beforeEach(() => { try { localStorage.clear(); } catch { /* ignore */ } document.body.className = ''; });

describe('room under the tutorial offer', () => {
  it('PADS THE BODY WHILE THE OFFER IS SHOWING', () => {
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    expect(screen.getByText(/First time here/), 'no offer on a fresh game').toBeTruthy();
    expect(document.body.classList.contains('tutorial-offer-open'),
      'the body has no room reserved under the offer').toBe(true);
  });

  it('takes the room away with the offer', async () => {
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    await act(async () => { fireEvent.click(screen.getByText('No thanks')); });
    expect(screen.queryByText(/First time here/)).toBeNull();
    expect(document.body.classList.contains('tutorial-offer-open'),
      'the padding outlived the offer').toBe(false);
  });

  it('reserves nothing on a game already seen', () => {
    // The flag RulesButton itself writes the moment an offer is shown.
    localStorage.setItem('tg.tutorialSeen.qa-room', '1');
    render(<RulesButton title="How" tutorial={Tut} gameKey="qa-room"><p>rules</p></RulesButton>);
    expect(screen.queryByText(/First time here/), 'a seen game offered again').toBeNull();
    expect(document.body.classList.contains('tutorial-offer-open'),
      'room was reserved with no offer to reserve it for').toBe(false);
  });
});
