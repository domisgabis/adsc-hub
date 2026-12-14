import { useEffect } from 'react';

/**
 * Uruchamia asynchroniczne pobieranie danych przy montowaniu i przy każdej
 * zmianie funkcji `load` (zwykle useCallback). Stan jest ustawiany dopiero
 * po odpowiedzi z Supabase, więc nie powoduje kaskadowych renderów.
 */
export function useLoad(load: () => Promise<unknown>): void {
  useEffect(() => {
    void load();
  }, [load]);
}
