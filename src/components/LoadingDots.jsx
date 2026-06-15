import { useEffect, useState } from 'react';

// Cycles the trailing dots 1 -> 2 -> 3 -> 2 -> 1 -> ... so "Loading" text
// pulses back and forth instead of sitting static.
const DOT_COUNTS = [1, 2, 3, 2];

export default function LoadingDots({ label = 'Loading', intervalMs = 400 }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setStep(s => (s + 1) % DOT_COUNTS.length), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return <>{label}{'.'.repeat(DOT_COUNTS[step])}</>;
}
