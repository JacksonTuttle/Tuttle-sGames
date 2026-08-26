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
  if (turnStartedAtRef.current === null) turnStartedAtRef.current = Date.now();
  const takenOverRef = useRef(false);

  const currentPlayer = players.find(p => p.uid === currentUid);
  const isAFKEligible = !!currentUid && !currentPlayer?.isAI;

  // Reset the clock whenever the acting player changes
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

  if (!isAFKEligible) {
    return { showCountdown: false, secondsLeft: 0, afkUid: null };
  }

  const elapsed = now - turnStartedAtRef.current;
  const showCountdown = elapsed >= warnAfterMs;
  const remaining = Math.max(0, warnAfterMs + countdownMs - elapsed);
  const secondsLeft = Math.ceil(remaining / 1000);

  if (showCountdown && remaining <= 0 && isHost && !takenOverRef.current) {
    takenOverRef.current = true;
    onTakeover(currentUid);
  }

  return { showCountdown, secondsLeft, afkUid: showCountdown ? currentUid : null };
}
