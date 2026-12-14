import { useEffect, useState } from 'react';

/** Wartość opóźniona o `delay` ms od ostatniej zmiany (np. wyszukiwanie w trakcie pisania). */
export function useDebouncedValue<T>(value: T, delay = 500): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
