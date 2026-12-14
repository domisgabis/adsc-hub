import { useEffect, useState } from 'react';

/** Aktualny czas odświeżany co `intervalMs` (bez wywołań nieczystych w renderze). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
