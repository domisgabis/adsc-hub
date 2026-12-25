import type {
  bookmaker_market_type_enum,
  edition_status_enum,
  entry_status_enum,
  qualifiers_rule_enum,
  selection_type_enum,
  song_role_enum,
  system_role_enum,
  ticket_status_enum,
  vote_bucket_enum,
} from '../types/database';

// ---------------------------------------------------------------------------
// Etapy edycji
// ---------------------------------------------------------------------------

export const EDITION_STATUSES: edition_status_enum[] = [
  'draft',
  'submissions_open',
  'submissions_review',
  'heats_draw',
  'heats_voting',
  'heats_closed',
  'heats_show',
  'final_draw',
  'final_voting',
  'final_closed',
  'final_show',
  'results_published',
];

export const STATUS_LABELS: Record<edition_status_enum, string> = {
  draft: 'Projekt',
  submissions_open: 'Zgłoszenia otwarte',
  submissions_review: 'Weryfikacja zgłoszeń',
  heats_draw: 'Losowanie heatów',
  heats_voting: 'Głosowanie w heatach',
  heats_closed: 'Heaty zamknięte — przed show',
  heats_show: 'Heats show',
  final_draw: 'Losowanie finału',
  final_voting: 'Głosowanie w finale',
  final_closed: 'Finał zamknięty — przed show',
  final_show: 'Final show',
  results_published: 'Wyniki opublikowane',
};

export function statusIndex(status: edition_status_enum): number {
  return EDITION_STATUSES.indexOf(status);
}

/** Czy edycja osiągnęła (lub minęła) dany etap. */
export function isAtLeast(status: edition_status_enum, target: edition_status_enum): boolean {
  return statusIndex(status) >= statusIndex(target);
}

/** Etapy, w których edycja jest jeszcze „w zgłoszeniach”. */
export function isSubmissionsPhase(status: edition_status_enum): boolean {
  return status === 'draft' || status === 'submissions_open' || status === 'submissions_review';
}

// ---------------------------------------------------------------------------
// Etykiety ENUM-ów
// ---------------------------------------------------------------------------

export const ROLE_LABELS: Record<system_role_enum, string> = {
  moderator: 'Moderator',
  technician: 'Technik',
  deputy_admin: 'Zastępca admina',
  admin: 'Administrator',
};

export function roleLabel(role: system_role_enum | null | undefined): string {
  return role ? ROLE_LABELS[role] : 'Uczestnik';
}

export const QUALIFIERS_RULE_LABELS: Record<qualifiers_rule_enum, string> = {
  ceil_half: 'Połowa (zaokrąglona w górę)',
  floor_half: 'Połowa (zaokrąglona w dół)',
  custom: 'Ręcznie ustalana',
};

export const ENTRY_STATUS_LABELS: Record<entry_status_enum, string> = {
  draft: 'Szkic',
  submitted: 'Wysłane',
  accepted: 'Zaakceptowane',
  rejected: 'Odrzucone',
  withdrawn: 'Wycofane',
};

export const SELECTION_LABELS: Record<selection_type_enum, string> = {
  internal: 'Wybór wewnętrzny',
  preselection: 'Preselekcje',
};

export const SONG_ROLE_LABELS: Record<song_role_enum, string> = {
  primary: 'Główna',
  preselection_candidate: 'Kandydat preselekcji',
  backup: 'Zapasowa',
};

export const BUCKET_LABELS: Record<vote_bucket_enum, string> = {
  heat_jury: 'Jury heatu',
  host_jury: 'Jury hosta',
  non_heat_voter: 'Głosujący spoza heatu (ROTW)',
  final_jury: 'Jury finału',
  final_tele: 'Widzowie finału',
};

export const MARKET_LABELS: Record<bookmaker_market_type_enum, string> = {
  to_qualify_final: 'Awans do finału',
  to_win_edition: 'Zwycięstwo w edycji',
};


export const TICKET_STATUS_LABELS: Record<ticket_status_enum, string> = {
  open: 'Otwarte',
  in_progress: 'W trakcie',
  resolved: 'Rozwiązane',
  closed: 'Zamknięte',
};

// ---------------------------------------------------------------------------
// Formatowanie
// ---------------------------------------------------------------------------

/** „1 start”, „2 starty”, „5 startów”, „22 starty”. */
export function startsLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (count === 1) return 'start';
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'starty';
  return 'startów';
}

export function editionName(editionNumber: number): string {
  return `ADSC ${String(editionNumber).padStart(2, '0')}`;
}

export function secondsToTimestamp(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return '';
  const safe = Math.max(0, Math.round(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/** Zamienia „M:SS” na sekundy; null, gdy format jest niepoprawny. */
export function timestampToSeconds(value: string): number | null {
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** ISO (UTC) → wartość pola datetime-local w strefie użytkownika. */
export function toLocalInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Wartość datetime-local (czas lokalny) → ISO (UTC). */
export function fromLocalInputValue(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function formatDateTime(iso: string | null | undefined, fallback = 'Nieustalone'): string {
  if (!iso) return fallback;
  return new Date(iso).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Widełki dat (kolumny date, RRRR-MM-DD) — bez przesunięć stref czasowych. */
export function formatDateRange(from: string | null | undefined, to: string | null | undefined, fallback = 'dowolna'): string {
  const format = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('pl-PL', { dateStyle: 'medium' });
  if (from && to) return `${format(from)} – ${format(to)}`;
  if (from) return `od ${format(from)}`;
  if (to) return `do ${format(to)}`;
  return fallback;
}

export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(url);
  return match ? match[1] : null;
}

export function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Link YouTube z przewinięciem do momentu recapu. */
export function youtubeAtTimestamp(url: string, seconds: number | null | undefined): string {
  if (!seconds) return url;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set('t', `${seconds}s`);
    return parsed.toString();
  } catch {
    return url;
  }
}

// ---------------------------------------------------------------------------
// Reguły konkursowe
// ---------------------------------------------------------------------------

export const DEFAULT_POINTS = [12, 10, 8, 7, 6, 5, 4, 3, 2, 1];

/** Domyślna punktacja dla danej liczby miejsc (dłuższe listy dostają 0 pkt). */
export function defaultPointsFor(positions: number): number[] {
  return Array.from({ length: Math.max(0, positions) }, (_, index) => DEFAULT_POINTS[index] ?? 0);
}

/** Liczba awansów z heata według reguły edycji lub ręcznej korekty. */
export function qualifiersFor(rule: qualifiers_rule_enum, entriesCount: number, override: number | null): number {
  if (override != null) return Math.max(0, Math.min(entriesCount, override));
  if (rule === 'floor_half') return Math.floor(entriesCount / 2);
  return Math.ceil(entriesCount / 2);
}

/** Bezstronny los z kryptograficznego źródła. */
export function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return Math.floor((buffer[0] / 2 ** 32) * maxExclusive);
}

/** Tasowanie Fishera–Yatesa. */
export function shuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message);
  return String(error);
}
