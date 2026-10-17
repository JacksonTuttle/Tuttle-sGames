import { useEffect, useRef, useState } from 'react';

/** How long a room may sit with nothing happening before the host closes it. */
export const IDLE_CLOSE_MS = 5 * 60 * 1000;
/** How much of that is spent warning the room rather than just ending it. */
export const IDLE_WARN_MS = 60 * 1000;

/**
 * What an idle clock says right now. Pure, so every boundary can be checked
 * exactly rather than by waiting five minutes.
 */
export function idleState({ lastActiveAt, now, idleMs = IDLE_CLOSE_MS, warnMs = IDLE_WARN_MS }) {
  if (!lastActiveAt) return { warn: false, expired: false, secondsLeft: null };
  const left = lastActiveAt + idleMs - now;
  if (left <= 0) return { warn: false, expired: true, secondsLeft: 0 };
  // Math.ceil, so the last second shows "1" rather than "0" for a second.
  return { warn: left <= warnMs, expired: false, secondsLeft: Math.ceil(left / 1000) };
}

/**
 * The signature of "something happened in this room".
 *
 * Deliberately NOT a timestamp written to the room: that would be a write
 * every time anybody did anything, on a document six phones are already
 * subscribed to, to answer a question each of them can answer on its own.
 * Any change to this string is activity, and every phone agrees what it is.
 *
 * `ready` is in it because readying up is the most common thing a lobby does
 * while it waits, and a room where people are pressing buttons is not idle.
 */
export function roomActivityKey(room) {
  if (!room) return '';
  const ready = Object.keys(room.ready || {}).sort().join(',');
  const left = Object.keys(room.left || {}).sort().join(',');
  return [
    room.phase, room.round, (room.players || []).length,
    room.revealStep, room.startAt, ready, left,
  ].join('|');
}

/**
 * useIdleRoomClose — the host closes a room nobody is using.
 *
 * ── THE REQUEST ─────────────────────────────────────────────────────────────
 *
 * "Can we make it so that if a Word Hunt game is idle for more than 5 minutes
 * to close the room?"
 *
 * ── WHY THE HOST, AND WHY NOTHING IS WRITTEN WHILE IT COUNTS ────────────────
 *
 * Only the host may delete a room, and the host is always there — a host who
 * leaves closes it on the way out (leaveRoom), so there is no case where the
 * room outlives them and needs somebody else to sweep it. That also means
 * this needs no rule of its own and no new field: the clock is local to the
 * host's phone, reset whenever the room's activity key moves, and the only
 * write it ever makes is the close itself.
 *
 * ── IT WARNS, BECAUSE A ROOM VANISHING IS WORSE THAN A ROOM SITTING ─────────
 *
 * Five minutes is not long if you are waiting for a cousin to put their shoes
 * on, and a lobby that disappeared with no explanation would read as the app
 * breaking. So the last minute is spent saying so, with a button that puts
 * the clock back — which is also the honest shape of it: the room closes
 * because nobody is there, and somebody pressing a button is somebody being
 * there.
 *
 * ── ONLY BETWEEN ROUNDS ─────────────────────────────────────────────────────
 *
 * A round is ninety seconds and moves the room through four phases, so it
 * cannot idle; counting during one would only risk closing a room that is
 * being played. The clock runs in the lobby and on the reveal, which are the
 * two places a room is ever left sitting.
 */
export function useIdleRoomClose({ isHost, room, code, onClose }) {
  /**
   * BOTH CLOCKS ARE STATE, AND NEITHER IS READ FROM Date.now() DURING A
   * RENDER. `now` is moved by the interval, `lastActiveAt` by the activity
   * check below, and the render only subtracts them — which is what keeps
   * this component pure enough for the React Compiler to keep its hands on
   * it. An earlier version kept both in refs and called Date.now() in the
   * body; the lint gate called it impure, and it was right.
   */
  const [now, setNow] = useState(() => Date.now());
  const [lastActiveAt, setLastActiveAt] = useState(() => Date.now());
  const [prevKey, setPrevKey] = useState(null);
  const closedRef = useRef(false);

  const idling = !!isHost && !!code && (room?.phase === 'lobby' || room?.phase === 'reveal');
  const key = roomActivityKey(room);

  /**
   * Activity puts the clock back. This is the documented "adjust state while
   * rendering" shape rather than an effect: an effect would need a setState
   * in its body, which is the rule most of this repo's lint baseline is
   * already made of, and it would also repaint a frame later than the thing
   * it is reacting to.
   */
  if (key !== prevKey) {
    setPrevKey(key);
    setLastActiveAt(now);
  }

  useEffect(() => {
    if (!idling) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [idling]);

  const state = idling
    ? idleState({ lastActiveAt, now })
    : { warn: false, expired: false, secondsLeft: null };

  useEffect(() => {
    // `closedRef` because the close is a round trip and the interval keeps
    // ticking through it; without it an expired room would send a delete a
    // second for as long as the screen was up.
    if (!state.expired || closedRef.current) return;
    closedRef.current = true;
    onClose?.();
  }, [state.expired, onClose]);

  return {
    warn: state.warn,
    secondsLeft: state.secondsLeft,
    /** "We are still here" — puts the clock back without writing anything. */
    stayOpen: () => setLastActiveAt(Date.now()),
  };
}
