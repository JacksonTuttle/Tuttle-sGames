/**
 * useAFKCountdown.js — Detects when the acting player has been on the clock
 * too long and counts down to an AI takeover, shown to every player at the table.
 *
 * This is independent from the presence-based disconnect check (which detects
 * "gone from the app" via heartbeat timestamps): this one detects "still here,
 * but stalling on an active turn." Every client starts its own local timer when
 * `currentUid` changes — since all clients receive that change via the same
 * `onSnapshot` update at roughly the same moment, the displayed countdowns stay
 * close enough in sync without needing a synced `turnStartedAt` field.
 *
 * @param {object} opts
 * @param {string|null|undefined} opts.currentUid - uid of the player whose turn it is.
 * @param {{ uid: string, isAI?: boolean, name?: string }[]} opts.players
 * @param {boolean} opts.isHost - Only the host actually performs the takeover mutation.
 * @param {(uid: string) => void} opts.onTakeover - Called once, host-only, when the countdown reaches zero.
 * @param {number} [opts.warnAfterMs=30000] - How long to wait before showing the countdown.
 * @param {number} [opts.countdownMs=15000] - Length of the visible countdown.
 * @returns {{ showCountdown: boolean, secondsLeft: number, afkUid: string|null }}
 */

import { useEffect, useRef, useState } from 'react';

export function useAFKCountdown({ currentUid, players, isHost, onTakeover, warnAfterMs = 30000, countdownMs = 15000 }) {
  // A lazy initialiser: `useState(Date.now())` reads the clock on EVERY
  // render and discards the value after the first, which makes the render
  // impure — and an impure render is one React may re-run at any time. The
  // function form runs exactly once.
  const [now, setNow] = useState(() => Date.now());
  const turnStartedAtRef = useRef(null);
  const takenOverRef = useRef(false);

  const currentPlayer = players.find(p => p.uid === currentUid);
  const isAFKEligible = !!currentUid && !currentPlayer?.isAI;

  // Reset the clock whenever the acting player changes. This also does the
  // first stamp — it used to be done in the render body with a
  // `if (ref.current === null) ref.current = Date.now()`, which reads the clock
  // during a render and so makes the render impure. Until this has run the
  // elapsed time reads as zero, which is the truth about a turn that has only
  // just started.
  useEffect(() => {
    turnStartedAtRef.current = Date.now();
    takenOverRef.current = false;
    setNow(Date.now());
  }, [currentUid]);

  useEffect(() => {
    if (!isAFKEligible) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isAFKEligible]);

  const startedAt = turnStartedAtRef.current;
  const elapsed = startedAt === null ? 0 : now - startedAt;
  const showCountdown = isAFKEligible && elapsed >= warnAfterMs;
  const remaining = Math.max(0, warnAfterMs + countdownMs - elapsed);
  const expired = showCountdown && remaining <= 0;

  // The callback is reached through a ref so that firing the takeover does not
  // depend on the host having passed a stable function, and updated from an
  // effect rather than from the render body — assigning to a ref while
  // rendering is a write from a render React is free to throw away.
  const onTakeoverRef = useRef(onTakeover);
  useEffect(() => { onTakeoverRef.current = onTakeover; });

  // ── THE TAKEOVER FIRES FROM AN EFFECT, NOT FROM THE RENDER ────────────────
  //
  // This used to sit in the render body: reach zero, set takenOverRef, call
  // onTakeover. But onTakeover is handleAFKTakeover, which WRITES TO FIRESTORE
  // — it swaps the stalling player for an AI in the shared room document. A
  // render is not allowed to do that, and this app runs in StrictMode, so
  // renders are deliberately run more than once.
  //
  // The ref guard made it look safe, and that is the trap: React may start a
  // render, run this line, and then throw the render away. The write has
  // already gone out and the guard has already been set, so the one thing that
  // rescues a stalled table can be spent on a render that never happened. An
  // effect only runs for a render that was actually committed.
  useEffect(() => {
    if (!expired || !isHost || takenOverRef.current) return;
    takenOverRef.current = true;
    onTakeoverRef.current(currentUid);
  }, [expired, isHost, currentUid]);

  if (!isAFKEligible) {
    return { showCountdown: false, secondsLeft: 0, afkUid: null };
  }

  return {
    showCountdown,
    secondsLeft: Math.ceil(remaining / 1000),
    afkUid: showCountdown ? currentUid : null,
  };
}
