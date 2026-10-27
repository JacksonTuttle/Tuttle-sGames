import { useRef, useEffect } from "react";
import styles from "./Login.module.css";

/**
 * AuthLayout — the sign-in screens, over a looping background video.
 *
 * ── THE REPORT THE RETRY BELOW PRODUCED ─────────────────────────────────────
 *
 * "The request is not allowed by the user agent or the platform in the current
 * context, possibly because the user denied permission." — `where: promise`,
 * route **`/home`**, build 2.141.0.0, 03:01 UTC. The stack was two frames:
 * `play@[native code]` and one minified function in the entry chunk, which
 * resolved against that exact build to the retry that used to live here:
 *
 *     playPromise.catch(() => {
 *       const listener = () => {
 *         vid.play();                                 // <- no catch
 *         window.removeEventListener("touchstart", listener);
 *       };
 *       window.addEventListener("touchstart", listener, { once: true });
 *     });
 *
 * Two faults, and the ROUTE is what gives away the second one.
 *
 * THE RETRY'S OWN PROMISE WAS NOT CAUGHT. A `play()` that the autoplay policy
 * refuses rejects with exactly that NotAllowedError, and a rejection nobody
 * holds is what `window.onunhandledrejection` is for — so the app filed a
 * crash report about a background video.
 *
 * AND THE LISTENER OUTLIVED THE SCREEN. It went on `window`, and the cleanup
 * only ever removed the `loadedmetadata` one. So it survived signing in: the
 * player lands on the home screen, taps something there, and this fires and
 * calls `play()` on a <video> that is no longer in the document. That is why a
 * fault whose only code is on the login screen was reported from `/home`, and
 * it would have fired on whatever screen they happened to be on.
 *
 * `touchstart` was also the wrong moment to ask. Safari grants a page user
 * activation on `touchend`/`click`, not on the touch going DOWN, so the retry
 * was fairly likely to be refused a second time even on the login screen.
 * Both are listened for now — `touchstart` is kept because it is what shipped
 * and it costs nothing, and `click` is the one that actually carries the
 * activation.
 */
export default function AuthLayout({ children }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return undefined;

    // THE ONLY PLACE play() IS CALLED, so there is one `catch` to keep rather
    // than one per call site. Calling it on a video that is already playing
    // resolves, so being asked twice by two events costs nothing.
    const tryPlay = () => { vid.play()?.catch(() => {}); };

    const playVideo = () => {
      const playPromise = vid.play();
      // Refused — usually Low Power Mode or a data saver. Ask again the next
      // time the person touches the page, which is when the browser will
      // actually allow it.
      playPromise?.catch(() => {
        window.addEventListener("click", tryPlay, { once: true });
        window.addEventListener("touchstart", tryPlay, { once: true });
      });
    };

    vid.addEventListener("loadedmetadata", playVideo);
    return () => {
      vid.removeEventListener("loadedmetadata", playVideo);
      // BOTH, and this is the half that was missing. A window listener that
      // outlives its component fires on somebody else's screen, against a
      // <video> that has been unmounted. Removing one that was never added is
      // a no-op, so there is nothing to track.
      window.removeEventListener("click", tryPlay);
      window.removeEventListener("touchstart", tryPlay);
    };
  }, []);

  return (
    <div className={styles.wrapper}>
      {/* Background Video */}
      <video
        ref={videoRef}
        className={styles.video}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
      >
        <source src={`${import.meta.env.BASE_URL}background.mp4`} type="video/mp4" />
      </video>

      {/* Dark overlay */}
      <div className={styles.overlay}></div>

      {/* Page Content (login box, fields, etc.) */}
      {children}
    </div>
  );
}
