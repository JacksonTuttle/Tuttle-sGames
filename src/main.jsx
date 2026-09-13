import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
/**
 * ── THE SHARED UI PRIMITIVES, WHICH LIVE UNDER A GAME'S NAME ────────────────
 *
 * .golf-btn, .golf-player-item, .golf-modal, .golf-info, .golf-error and
 * .golf-input are not about golf. They are the app's button, list row, modal,
 * notice, error and text field, and about thirty screens with nothing to do
 * with golf use them — Friends, Add Friend, My Stats, the Shop, the
 * marketplace, the confirm modal. They grew up in Golf.css because golf was
 * written first, and the name stuck.
 *
 * THIS IMPORT IS LOAD-BEARING. Every *game* screen imports Golf.css itself, so
 * while the app was one CSS bundle the non-game screens got these rules for
 * free and nobody noticed they had never asked for them. Splitting the bundle
 * moved Golf.css into a lazily-loaded route chunk, and those screens started
 * rendering with NO rules for any of these classes: friend rows stacked
 * instead of laid out, avatars at full width, buttons as bare white pills, the
 * page title overlapping the status bar. It looked fine to anyone who opened a
 * card game first, because that pulled the chunk in — which is exactly why it
 * survived a release.
 *
 * ── AND WHY IT IS HERE RATHER THAN @import-ED AT THE TOP OF index.css ───────
 *
 * Order. index.css and Golf.css both define .golf-container and
 * .golf-game-screen at the same specificity, with different max-widths (the
 * app column vs 480px), so whichever lands last wins. Golf.css has always
 * landed after index.css, because components import it. An @import at the top
 * of index.css would put it FIRST and silently change how every golf screen
 * sizes itself on a desktop — fixing a phone bug by breaking a laptop.
 *
 * Imported here, after index.css, the order is exactly what it has always been.
 *
 * The real fix is to lift these primitives into their own stylesheet under an
 * honest name, leaving the genuinely golf-specific rules behind. That is a
 * rename across ~32 files and deserves doing deliberately.
 */
import './pages/games/golf/css/Golf.css'
import App from './App.jsx'
/**
 * App Check goes up BEFORE React does, and that ordering is the whole point.
 *
 * It attaches a "this really is the app" token to Firebase requests, so it has
 * to be running before the first one goes out — and the first one goes out
 * during App's own mount, when auth resolves. Starting it inside a component
 * would leave the opening requests of every session unverified, which is
 * precisely the window a script would use once enforcement is on.
 *
 * It is a no-op until a site key is set. See utils/appCheck.js.
 */
import { startAppCheck } from './utils/appCheck'
// React's own "I recovered from that" notices, routed by their cause rather
// than reported as "Minified React error #520" — see errorLog.js.
import { onRecoverableError } from './utils/errorLog'

startAppCheck()

createRoot(document.getElementById('root'), { onRecoverableError }).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
