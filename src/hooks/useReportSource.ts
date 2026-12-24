import { useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Opis miejsca dla zgłoszeń błędów/uwag (flaga w navbarze). Strony szczegółów
 * podają nazwę (np. „Strona artysty: adamusic”), a dla pozostałych opis
 * wynika z adresu. Opis jest przypięty do ścieżki, więc po przejściu na inną
 * stronę nie „przecieka”.
 */
type Source = { path: string; label: string } | null;

let current: Source = null;
const listeners = new Set<() => void>();

function setSource(next: Source) {
  current = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Strona ustawia opis miejsca (np. po wczytaniu nazwy artysty). */
export function useReportSource(label: string | null | undefined) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!label) return;
    const entry = { path: pathname, label };
    setSource(entry);
    return () => {
      if (current === entry) setSource(null);
    };
  }, [label, pathname]);
}

const MANAGEMENT_LABELS: Record<string, string> = {
  users: 'Zarządzanie: Użytkownicy',
  submissions: 'Zarządzanie: Zgłoszenia',
  database: 'Zarządzanie: Edytuj bazę',
  technical: 'Zarządzanie: Narzędzia techniczne',
};

function fallbackLabel(pathname: string): string {
  const [first, second] = pathname.split('/').filter(Boolean);
  switch (first) {
    case undefined: return 'Strona główna';
    case 'editions': return second ? `Edycja ADSC ${second.padStart(2, '0')}` : 'Lista edycji';
    case 'database': return 'Archiwum';
    case 'stats': return 'Statystyki';
    case 'about': return 'O konkursie';
    case 'profile': return 'Mój profil';
    case 'songs': return `Strona piosenki #${second ?? '?'}`;
    case 'artists': return `Strona artysty #${second ?? '?'}`;
    case 'users': return 'Strona uczestnika';
    case 'countries': return 'Strona uczestnika';
    case 'management': return MANAGEMENT_LABELS[second ?? ''] ?? 'Zarządzanie';
    default: return pathname;
  }
}

/** Opis i adres bieżącego miejsca — do zapisania przy zgłoszeniu. */
export function useCurrentReportSource(): { label: string; path: string } {
  const { pathname, search } = useLocation();
  const source = useSyncExternalStore(subscribe, () => current);
  return {
    label: source && source.path === pathname ? source.label : fallbackLabel(pathname),
    path: `${pathname}${search}`,
  };
}
