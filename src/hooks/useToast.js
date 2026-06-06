/**
 * useToast.js — Lightweight auto-dismiss toast hook.
 *
 * Returns a `toast` string (the current message) and a `showToast` function.
 * Calling showToast(message) displays the message and clears it automatically
 * after `durationMs` milliseconds.
 *
 * @param {number} [durationMs=2500] - How long the toast is visible.
 * @returns {{ toast: string, showToast: (msg: string) => void }}
 */

import { useState, useCallback, useRef } from 'react';

export function useToast(durationMs = 2_500) {
  const [toast, setToast] = useState('');
  const timerRef = useRef(null);

  const showToast = useCallback((message) => {
    setToast(message);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setToast(''), durationMs);
  }, [durationMs]);

  return { toast, showToast };
}
