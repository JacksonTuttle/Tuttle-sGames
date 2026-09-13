/**
 * ErrorBoundary — what the player sees instead of a white screen.
 *
 * ── WHY IT LOOKS LIKE THIS ──────────────────────────────────────────────────
 *
 * A React app with no boundary unmounts the entire tree when anything in it
 * throws, leaving a blank page with no explanation and no way back. On a phone
 * that is indistinguishable from the app being broken forever, and the only
 * recovery a player knows is to close the tab — which is also the thing that
 * throws away everything on screen.
 *
 * So this offers the two ways out that actually work, in the order a person
 * will want them: go back to Home (which remounts the tree and usually clears
 * it, since most faults are one screen's state), and reload (which clears the
 * rest). It says the error has been reported, because it has, and it shows the
 * message — this is a family's app and the person reading it is as likely to
 * be the developer as not.
 *
 * ── A CLASS COMPONENT, AND THERE IS NO CHOICE ───────────────────────────────
 *
 * getDerivedStateFromError and componentDidCatch have no hook equivalents.
 * React has not shipped one, and every "useErrorBoundary" in the wild is a
 * class with a hook painted on it. This is the one place in the codebase where
 * a class is not a style decision.
 */
import { Component } from 'react';
import { logClientError } from '../utils/errorLog';
import { isChunkLoadError, chunkLoadReport } from '../utils/chunkLoad';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // A SCREEN THAT DID NOT DOWNLOAD IS NOT A SCREEN THAT CRASHED. Twelve
    // reports in a minute for "Importing a module script failed." on a phone
    // with no signal is what this branch answers — see chunkLoad.js. Offline
    // writes nothing; online writes one normalised line, so the log can still
    // say when a chunk is missing from a deploy.
    if (isChunkLoadError(error)) {
      const report = chunkLoadReport(error);
      if (report) logClientError({ error: report, where: 'chunk' });
      return;
    }
    // The component stack is the useful half when the JS stack is minified: it
    // names the components by their real names, which survive the build.
    // Appended to the error's own stack rather than sent as a field, so
    // grouping still keys on the fault and not on where it surfaced.
    const withStack = error instanceof Error ? error : new Error(String(error));
    if (info?.componentStack) {
      withStack.stack = `${withStack.stack || ''}\n--- components ---${info.componentStack}`;
    }
    logClientError({ error: withStack, where: 'render' });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    // The connection screen, not the crash screen. Nothing is wrong with the
    // route; the code for it did not arrive. Reload is the only retry there
    // is — React.lazy remembers a rejected import, so navigating back to the
    // same screen throws the same error without asking the network again.
    if (isChunkLoadError(error)) {
      return (
        <div style={{
          minHeight: '100dvh', display: 'grid', placeItems: 'center',
          background: '#0f1c14', color: '#e8d5a9', padding: '24px',
          textAlign: 'center', fontFamily: 'inherit',
        }}>
          <div style={{ maxWidth: 420 }}>
            <div style={{ fontSize: '2rem', marginBottom: 12 }}>📡</div>
            <h2 style={{ margin: '0 0 10px', fontSize: '1.15rem' }}>
              Couldn&rsquo;t load that screen
            </h2>
            <p style={{ fontSize: '0.85rem', opacity: 0.8, margin: '0 0 20px' }}>
              The app couldn&rsquo;t download it. Check your connection, then try
              again &mdash; nothing was lost.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                style={{
                  padding: '11px 20px', borderRadius: 11, cursor: 'pointer',
                  border: '1px solid #f0cf8c', background: 'rgba(240, 207, 140, 0.9)',
                  color: '#1a2b1f', font: 'inherit', fontWeight: 700,
                }}
                onClick={() => window.location.reload()}
              >
                Try Again
              </button>
              <button
                style={{
                  padding: '11px 20px', borderRadius: 11, cursor: 'pointer',
                  border: '1px solid rgba(232, 213, 169, 0.3)',
                  background: 'rgba(232, 213, 169, 0.08)',
                  color: '#e8d5a9', font: 'inherit', fontWeight: 700,
                }}
                onClick={() => {
                  window.location.hash = '#/home';
                  this.setState({ error: null });
                }}
              >
                Back to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div style={{
        minHeight: '100dvh', display: 'grid', placeItems: 'center',
        background: '#0f1c14', color: '#e8d5a9', padding: '24px',
        textAlign: 'center', fontFamily: 'inherit',
      }}>
        <div style={{ maxWidth: 420 }}>
          <div style={{ fontSize: '2rem', marginBottom: 12 }}>🐢</div>
          <h2 style={{ margin: '0 0 10px', fontSize: '1.15rem' }}>
            That screen fell over
          </h2>
          <p style={{ fontSize: '0.85rem', opacity: 0.8, margin: '0 0 6px' }}>
            It has been written down with what went wrong — nothing you were
            doing was lost anywhere else in the app.
          </p>
          <p style={{
            fontSize: '0.72rem', opacity: 0.55, margin: '0 0 20px',
            fontFamily: 'ui-monospace, monospace', wordBreak: 'break-word',
          }}>
            {String(error.message || error).slice(0, 160)}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {/* A hash change AND a state reset. Navigating alone leaves this
                boundary still holding an error and still rendering this, which
                looks exactly like the button not working. */}
            {/* INLINE, not `tt-btn tt-btn-go`. This screen renders when
                something has already gone wrong — possibly before the route
                chunk carrying those classes ever loaded — so it styles itself
                and depends on nothing. */}
            <button
              style={{
                padding: '11px 20px', borderRadius: 11, cursor: 'pointer',
                border: '1px solid #f0cf8c', background: 'rgba(240, 207, 140, 0.9)',
                color: '#1a2b1f', font: 'inherit', fontWeight: 700,
              }}
              onClick={() => {
                window.location.hash = '#/home';
                this.setState({ error: null });
              }}
            >
              Back to Home
            </button>
            <button
              style={{
                padding: '11px 20px', borderRadius: 11, cursor: 'pointer',
                border: '1px solid rgba(232, 213, 169, 0.3)',
                background: 'rgba(232, 213, 169, 0.08)',
                color: '#e8d5a9', font: 'inherit', fontWeight: 700,
              }}
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
