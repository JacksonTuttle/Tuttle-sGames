/**
 * r3fEvents — a pointer-event manager for <Canvas> that survives a canvas
 * whose DOM node has already gone.
 *
 * ── THE CRASH THIS EXISTS FOR ───────────────────────────────────────────────
 *
 * The app reported `null is not an object (evaluating 't.addEventListener')`
 * from inside react-three-fiber, on /home, with this stack:
 *
 *     connect  ←  onCreated  ←  (react commit internals)
 *
 * That is r3f's own `<Canvas>`. It renders a wrapper <div>, keeps a ref to it,
 * and when the WebGL root finishes booting it does, in `onCreated`:
 *
 *     state.events.connect(eventSource ? ... : divRef.current)
 *
 * and `connect` immediately calls `target.addEventListener(...)`. Nothing in
 * that path checks the target. Booting the root is asynchronous — `configure()`
 * is awaited and the render it triggers is committed by React's scheduler in a
 * later task — so a canvas that is unmounted, or hidden by a Suspense boundary
 * (React detaches refs for a hidden tree), between "start booting" and "commit"
 * hands `connect` a `divRef.current` that is now null, and the boot throws.
 *
 * That race is not theoretical here: `ItemPreview3D` mounts and unmounts its
 * canvases constantly. Previews are gated on an IntersectionObserver AND on a
 * shared budget of eight WebGL contexts, so scrolling the shop or the Games tab
 * tears one canvas down to hand its slot to another — a canvas can live for a
 * couple of hundred milliseconds, which is exactly the width of the window.
 *
 * ── WHY SKIPPING THE CONNECT IS THE RIGHT ANSWER, NOT A SWALLOWED ERROR ─────
 *
 * r3f already has a fallback, on the very next line of its Provider:
 *
 *     if (onCreated) onCreated(state);                          // ← throws today
 *     if (!store.getState().events.connected) connect(rootElement);
 *
 * `rootElement` is the <canvas> element itself. So leaving `connected` unset
 * when there is no div does not cost the scene its pointer events — it makes
 * r3f fall through and attach them to the canvas instead, which is a perfectly
 * good target and is where the events would have been raycast from anyway.
 * A canvas that really is gone gets its listeners on a detached node, which is
 * harmless; a canvas that was only hidden gets working events when it returns.
 */
import { events as createPointerEvents } from '@react-three/fiber';

/**
 * The stock r3f web pointer-event manager, with one guard on `connect`.
 *
 * Pass it to every <Canvas> as `events={safePointerEvents}`.
 * `r3fEvents.test.js` fails the build for a <Canvas> that forgets.
 */
export function safePointerEvents(store) {
  const manager = createPointerEvents(store);
  return {
    ...manager,
    connect: (target) => {
      // The whole fix. `target` is r3f's `divRef.current`, which is null when
      // the canvas was torn down while its WebGL root was still booting.
      if (!target) return;
      manager.connect(target);
    },
  };
}
