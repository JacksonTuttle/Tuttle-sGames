/**
 * errorBoundaryChunk.test.jsx — the boundary shows a connection screen, not a
 * crash screen, when a route's code did not download.
 *
 * "Importing a module script failed." — twelve reports in a minute, one
 * person, on a build that had been live for ten hours. The person saw "That
 * screen fell over" with a monospace error under it, twelve times, and each
 * Reload filed the fault again because the throttle lives in memory. Nothing
 * in /turtle or /daily-racer was broken.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const logClientError = vi.fn(() => Promise.resolve(true));
vi.mock('../../utils/errorLog', () => ({ logClientError: (...a) => logClientError(...a) }));

const { default: ErrorBoundary } = await import('../../components/ErrorBoundary');
const { REPORT_KEY } = await import('../../utils/chunkLoad');

function Throws({ error }) { throw error; }

const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
const setOnline = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });

/**
 * THE MARK IS CLEARED BETWEEN CASES, and that is not tidying up.
 *
 * The chunk report is throttled in sessionStorage now so that one bad
 * connection does not file a line per reload (see chunkLoad.js). sessionStorage
 * is shared by every case in this file, so without this the second case to
 * render a chunk failure would see the first case's mark and report nothing —
 * every assertion about a line being written would depend on which case ran
 * first. The throttle has its own cases, in chunkLoad.test.js.
 */
beforeEach(() => {
  logClientError.mockClear(); quiet(); setOnline(true);
  window.sessionStorage.removeItem(REPORT_KEY);
});

describe('a chunk that did not download', () => {
  const safari = new Error('Importing a module script failed.');

  it('SHOWS THE CONNECTION SCREEN, not the crash screen', () => {
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    expect(screen.getByText(/couldn.t load that screen/i)).toBeTruthy();
    expect(screen.getByText(/check your connection/i)).toBeTruthy();
    expect(screen.queryByText(/that screen fell over/i)).toBeNull();
    // No monospace error line: the person is not the developer here.
    expect(screen.queryByText(/Importing a module script failed/)).toBeNull();
  });

  it('offers Try Again, which is a reload — React.lazy remembers a failed import', () => {
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /back to home/i })).toBeTruthy();
  });

  it('WRITES NOTHING TO THE LOG WHILE OFFLINE', () => {
    setOnline(false);
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    expect(logClientError).not.toHaveBeenCalled();
  });

  it('writes ONE normalised line while online, under its own bucket', () => {
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    expect(logClientError).toHaveBeenCalledTimes(1);
    const { error, where } = logClientError.mock.calls[0][0];
    expect(where).toBe('chunk');
    expect(error.message).toMatch(/failed to download while online/);
  });

  it('AND NOT AGAIN AFTER THE RELOAD IT ASKS FOR', () => {
    /**
     * The fault: three lines in one minute, one person, /turtle, 2.141.0.0.
     * The only button on that screen is a reload, lazyRoute reloads on its own
     * as well, and errorLog's throttle is in memory — so every reload filed the
     * same line again. logClientError is mocked here, which stands in for that
     * emptied throttle exactly: nothing but chunkLoad's own mark can stop a
     * second line, and the mark is in sessionStorage, which a reload keeps.
     *
     * Sabotage: drop the decideChunkReport guard and this fails with 2.
     */
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    render(<ErrorBoundary><Throws error={safari} /></ErrorBoundary>);
    expect(logClientError, 'one episode filed one line per reload')
      .toHaveBeenCalledTimes(1);
  });
});

describe('an ordinary crash is unchanged', () => {
  it('still shows the crash screen and logs it as a render fault', () => {
    render(<ErrorBoundary><Throws error={new Error('boom')} /></ErrorBoundary>);
    expect(screen.getByText(/that screen fell over/i)).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
    expect(logClientError).toHaveBeenCalledTimes(1);
    expect(logClientError.mock.calls[0][0].where).toBe('render');
  });

  it('is logged even when offline — a bug is a bug wherever the phone is', () => {
    setOnline(false);
    render(<ErrorBoundary><Throws error={new Error('boom')} /></ErrorBoundary>);
    expect(logClientError).toHaveBeenCalledTimes(1);
  });
});
