/**
 * photoReport.test.jsx — the button a player uses to say "that picture is
 * wrong", and the gesture that reaches it from anywhere in the app.
 *
 * ── WHAT IS ACTUALLY AT RISK HERE ───────────────────────────────────────────
 *
 * Not that reporting works — that is one setDoc. The risks are the two ends of
 * it. At one end, a gesture living on every avatar in the app must not fire
 * when somebody taps a friend row, scrolls a leaderboard past a face, or plays
 * a card; a report sheet interrupting a game is how a feature gets switched
 * off. At the other, a report must not carry a photo, because the whole point
 * of the previous release was that a picture lives in exactly one document.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';

const mockSetDoc = vi.fn(async () => {});
const mockBlock = vi.fn(async () => {});
// The sheet blocks as well as reports now. blocks.js pulls in friends.js and
// half of firebase/firestore; the sheet's contract with it is one call.
vi.mock('../../utils/social/blocks', () => ({ blockPlayer: (...a) => mockBlock(...a) }));
vi.mock('../../utils/social/guest', () => ({ isGuest: () => false }));
vi.mock('../../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'me' } } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'photoReports'),
  documentId: vi.fn(() => '__name__'),
  query: vi.fn((...parts) => ({ parts })),
  where: vi.fn((field, op, value) => ({ field, op, value })),
  getDocs: vi.fn(async () => ({ docs: [], empty: true })),
  deleteDoc: vi.fn(async () => {}),
  writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(async () => {}) })),
  serverTimestamp: vi.fn(() => 'NOW'),
  doc: vi.fn((_db, col, id) => ({ col, id })),
  setDoc: (...args) => mockSetDoc(...args),
}));

const PlayerAvatar = (await import('../../components/PlayerAvatar')).default;
const ReportPhotoSheet = (await import('../../components/ReportPhotoSheet')).default;
const { primePhoto, _resetPhotoDirectory } = await import('../../utils/social/photoDirectory');
const { reportTarget, _resetReportPrompt } = await import('../../utils/social/reportPrompt');
const { MAX_REASON } = await import('../../utils/social/photoReports');

const PIC = 'data:image/jpeg;base64,AAAA';
const HOLD = 600;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  mockSetDoc.mockClear();
  mockBlock.mockClear();
  _resetPhotoDirectory();
  _resetReportPrompt();
});
afterEach(() => vi.useRealTimers());

/** Press and hold an element for `ms`, the way a thumb does. */
async function hold(el, ms = HOLD + 50) {
  fireEvent.pointerDown(el);
  await act(async () => { vi.advanceTimersByTime(ms); });
}

describe('the gesture, which lives on every avatar in the app', () => {
  it('OPENS THE SHEET ON A LONG PRESS', async () => {
    // There is no room for a visible Report button on a lobby row or a
    // leaderboard row at 390px — they are already full — and the photo has to
    // be reportable from all of them. Press-and-hold is the phone convention
    // for "more options" and costs no pixels.
    primePhoto('them', PIC);
    render(<PlayerAvatar uid="them" name="Them" />);
    await hold(screen.getByRole('img'));
    expect(reportTarget()?.uid, 'a long press on a photo did nothing').toBe('them');
  });

  it('DOES NOT FIRE ON AN ORDINARY TAP', async () => {
    /**
     * The property that makes this safe to put on every avatar in the app.
     * Friend rows open a profile, lobby rows have buttons either side, and
     * seats at a card table are tapped constantly — if a quick press opened a
     * modal, the feature would be switched off within a day.
     */
    primePhoto('them', PIC);
    render(<PlayerAvatar uid="them" name="Them" />);
    const img = screen.getByRole('img');
    fireEvent.pointerDown(img);
    await act(async () => { vi.advanceTimersByTime(120); });
    fireEvent.pointerUp(img);
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(reportTarget(), 'a normal tap opened the report sheet').toBe(null);
  });

  it('AND A PRESS THAT TURNS INTO A SCROLL IS CANCELLED', async () => {
    // pointercancel is what a browser fires when a press becomes a scroll.
    // Without handling it, flicking a leaderboard past somebody's face would
    // open the sheet — which is the same bug as firing on a tap, but only on
    // the screens with the most avatars.
    primePhoto('them', PIC);
    render(<PlayerAvatar uid="them" name="Them" />);
    const img = screen.getByRole('img');
    fireEvent.pointerDown(img);
    await act(async () => { vi.advanceTimersByTime(200); });
    fireEvent.pointerCancel(img);
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(reportTarget(), 'scrolling past a face opened the report sheet').toBe(null);
  });

  it('offers nothing on your OWN face', async () => {
    // auth.currentUser is 'me'. Reporting yourself is noise; Edit Profile is
    // where you take your own picture down.
    primePhoto('me', PIC);
    render(<PlayerAvatar uid="me" name="Me" />);
    await hold(screen.getByRole('img'));
    expect(reportTarget()).toBe(null);
  });

  it('and nothing on an initials circle, which has no photo to report', async () => {
    render(<PlayerAvatar uid="them" name="Them" />);
    expect(screen.queryByRole('img')).toBe(null);
    // Nothing to press: the fallback is a div, and it carries no handlers.
    const circle = screen.getByText('T');
    fireEvent.pointerDown(circle);
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(reportTarget()).toBe(null);
  });
});

describe('what the report carries', () => {
  const openAndSend = async (reason) => {
    primePhoto('them', PIC);
    render(<><PlayerAvatar uid="them" name="Bad Actor" /><ReportPhotoSheet /></>);
    await hold(screen.getByRole('img'));
    await screen.findByRole('button', { name: /cancel/i });
    if (reason !== undefined) {
      fireEvent.change(screen.getByPlaceholderText(/what's wrong/i), { target: { value: reason } });
    }
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^report$/i })); });
    await waitFor(() => expect(mockSetDoc).toHaveBeenCalled());
    return mockSetDoc.mock.calls[0];
  };

  it('NAMES A uid AND NEVER CARRIES THE PHOTO', async () => {
    /**
     * The whole point of the previous release was that a picture lives in
     * exactly one document, `users/{uid}.photoURL`. A report that copied the
     * image would recreate the hole in a new collection — an image written by
     * an ordinary client, somewhere something might later render it.
     */
    const [, data] = await openAndSend('it is horrible');
    expect(data.targetUid).toBe('them');
    expect(JSON.stringify(data), 'the report carried a copy of the photo')
      .not.toMatch(/data:image/);
  });

  it('USES A DOC ID OF reporter_target, so reporting twice overwrites', async () => {
    // The anti-spam property, and the rules enforce the same thing. Without it
    // one annoyed player is an unbounded number of documents, and the admin
    // panel's count would mean "taps" rather than "people".
    const [ref] = await openAndSend();
    expect(ref).toEqual({ col: 'photoReports', id: 'me_them' });
  });

  it('sends the reporter as themselves, not as the person being reported', async () => {
    const [, data] = await openAndSend();
    expect(data.reporterUid).toBe('me');
  });

  it('BOUNDS THE REASON before the database has to refuse it', async () => {
    // The rules cap it at 300. Sending 301 would be denied with no explanation
    // a player could act on, so the client cuts it to length instead.
    const [, data] = await openAndSend('x'.repeat(MAX_REASON + 200));
    expect(data.reason.length).toBe(MAX_REASON);
  });
});

describe('what the player is told', () => {
  const open = async () => {
    primePhoto('them', PIC);
    render(<><PlayerAvatar uid="them" name="Bad Actor" /><ReportPhotoSheet /></>);
    await hold(screen.getByRole('img'));
    // The sheet body is lazy-loaded (it is not in the first load); wait for it.
    await screen.findByRole('button', { name: /cancel/i });
  };

  it('CONFIRMS, so nobody taps Report four times wondering if it worked', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^report$/i })); });
    await waitFor(() => expect(screen.getByText(/thanks for telling us/i)).toBeTruthy());
  });

  it('promises the reported player is not told who reported them', async () => {
    // The promise the rules actually keep — reports are admin-read-only — and
    // the reason a child will use this at all.
    await open();
    expect(screen.getByText(/nobody is told who reported it/i)).toBeTruthy();
  });

  it('SAYS SO WHEN IT FAILS, rather than claiming it sent', async () => {
    await open();
    mockSetDoc.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^report$/i })); });
    await waitFor(() => expect(screen.getByText(/didn't send/i)).toBeTruthy());
    expect(screen.queryByText(/thanks for telling us/i),
      'a failed report was reported as sent').toBe(null);
  });

  it('cancels without sending anything', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /cancel/i })); });
    expect(mockSetDoc).not.toHaveBeenCalled();
    expect(reportTarget()).toBe(null);
  });

  it('and forgets the typed reason, so the next report does not inherit it', async () => {
    // Two different people, one stale sentence. The reason box is free text
    // about a specific picture, and carrying it over would attach one person's
    // complaint to somebody else's face.
    //
    // ONE sheet and two avatars, which is the real arrangement — the sheet is
    // mounted once in App.jsx for the whole app precisely so that a screen full
    // of avatars is not a screen full of modals. A first version of this test
    // rendered a second sheet and failed on two matching textareas, which was
    // the test being wrong about the app rather than the app being wrong.
    primePhoto('them', PIC);
    primePhoto('other', PIC);
    render(
      <>
        <PlayerAvatar uid="them" name="Bad Actor" />
        <PlayerAvatar uid="other" name="Someone Else" />
        <ReportPhotoSheet />
      </>,
    );
    const [first, second] = screen.getAllByRole('img');

    await hold(first);
    fireEvent.change(screen.getByPlaceholderText(/what's wrong/i), { target: { value: 'awful' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /cancel/i })); });

    await hold(second);
    expect(reportTarget()?.uid).toBe('other');
    expect(screen.getByPlaceholderText(/what's wrong/i).value,
      "one player's complaint was carried onto another player's report").toBe('');
  });
});

describe('reporting a player, not only a photo', () => {
  const open = async () => {
    primePhoto('them', PIC);
    render(<><PlayerAvatar uid="them" name="Bad Actor" /><ReportPhotoSheet /></>);
    await hold(screen.getByRole('img'));
    // The sheet body is lazy-loaded (it is not in the first load); wait for it.
    await screen.findByRole('button', { name: /cancel/i });
  };

  it('SENDS THE KIND THE PLAYER PICKED — a name report must not read as a photo flag', async () => {
    await open();
    fireEvent.click(screen.getByRole('radio', { name: /their name/i }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^report$/i })); });
    const [, data] = mockSetDoc.mock.calls[0];
    expect(data.kind).toBe('name');
  });

  it('defaults to the photo, which is what the long-press on a picture means', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^report$/i })); });
    expect(mockSetDoc.mock.calls[0][1].kind).toBe('photo');
  });

  it('BLOCKS FROM THE SAME SHEET, and says what that did', async () => {
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /block bad actor/i })); });
    expect(mockBlock).toHaveBeenCalledWith('me', 'them');
    expect(mockSetDoc, 'blocking is not a report').not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/bad actor is blocked/i)).toBeTruthy());
    expect(screen.getByText(/undo this in settings/i)).toBeTruthy();
  });

  it('says so when the block fails, rather than pretending', async () => {
    await open();
    mockBlock.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /block bad actor/i })); });
    await waitFor(() => expect(screen.getByText(/didn't send/i)).toBeTruthy());
    expect(screen.queryByText(/is blocked/i)).toBe(null);
  });
});
