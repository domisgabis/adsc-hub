import type { edition_status_enum, editions, heats, submissions } from '../types/database';

// ---------------------------------------------------------------------------
// Nawigacja strony edycji
// ---------------------------------------------------------------------------

/**
 * Zakładki strony edycji. Kolejność jest stała (chronologia konkursu);
 * zakładka pojawia się dopiero, gdy ma sens na danym etapie.
 */
export type EditionTab = 'start' | 'submit' | 'preselections' | 'ranking' | 'heats' | 'final' | 'bookmaker' | 'awards' | 'manage';

/** Adres zakładki edycji; `sub` to id heatu albo zgłoszenia preselekcji. */
export function editionPath(editionId: number, tab: EditionTab = 'start', sub?: number | string | null): string {
  const params = new URLSearchParams();
  if (tab !== 'start') params.set('tab', tab);
  if (sub != null && sub !== '') params.set('sub', String(sub));
  const query = params.toString();
  return `/editions/${editionId}${query ? `?${query}` : ''}`;
}

/** Zakładka, w której toczy się bieżący etap (oznaczana kropką „teraz”; finał jej nie dostaje). */
export function liveTab(status: edition_status_enum): EditionTab | null {
  switch (status) {
    case 'submissions_open': return 'submit';
    case 'submissions_review': return 'ranking';
    case 'heats_draw':
    case 'heats_voting':
    case 'heats_closed':
    case 'heats_show': return 'heats';
    default: return null;
  }
}

// ---------------------------------------------------------------------------
// Etapy i terminy
// ---------------------------------------------------------------------------

/** Kamienie milowe edycji w kolejności — jedno źródło dla harmonogramu, odliczania i formularzy. */
export const EDITION_MILESTONES = [
  { key: 'submissions_opens_at', label: 'Otwarcie zgłoszeń' },
  { key: 'submissions_closes_at', label: 'Zamknięcie zgłoszeń' },
  { key: 'heats_voting_opens_at', label: 'Otwarcie heatów' },
  { key: 'heats_voting_closes_at', label: 'Zamknięcie heatów' },
  { key: 'heats_show_at', label: 'Heats show' },
  { key: 'final_voting_opens_at', label: 'Otwarcie finału' },
  { key: 'final_voting_closes_at', label: 'Zamknięcie finału' },
  { key: 'final_show_at', label: 'Final show' },
  { key: 'results_published_at', label: 'Zamknięcie edycji i publikacja wyników' },
] as const satisfies ReadonlyArray<{ key: keyof editions; label: string }>;

export type MilestoneKey = (typeof EDITION_MILESTONES)[number]['key'];

/**
 * Indeks ostatniego kamienia milowego, którego data minęła (-1 = żaden).
 * Ta sama reguła wyznacza etap edycji w bazie (private.edition_stage).
 */
export function currentMilestoneIndex(edition: editions, now: number): number {
  return EDITION_MILESTONES.findLastIndex(({ key }) => {
    const at = edition[key];
    return Boolean(at && new Date(at).getTime() <= now);
  });
}

/** Etap to ostatni miniony kamień milowy, więc daty muszą iść po kolei także między grupami. */
export function scheduleOrderError(schedule: Record<MilestoneKey, string>): string | null {
  const dated = EDITION_MILESTONES.filter(({ key }) => schedule[key]);
  const wrong = dated.findIndex(({ key }, index) => index > 0 && new Date(schedule[key]) < new Date(schedule[dated[index - 1].key]));
  return wrong < 0 ? null : `Popraw harmonogram: „${dated[wrong].label}” nie może być przed „${dated[wrong - 1].label}”.`;
}

export type Deadline = { label: string; at: string };

/** Najbliższy zaplanowany kamień milowy (do odliczania w nagłówku). */
export function stageDeadline(edition: editions, now: number): Deadline | null {
  const next = EDITION_MILESTONES.slice(currentMilestoneIndex(edition, now) + 1).find(({ key }) => edition[key]);
  return next ? { label: next.label, at: edition[next.key]! } : null;
}

/** „za 2 dni 4 godz.”, „za 35 min”, „3 godz. temu”. */
export function relativeTime(iso: string, now: number): string {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86400000);
  const hours = Math.floor((abs / 3600000) % 24);
  const minutes = Math.max(1, Math.floor((abs / 60000) % 60));
  const text = days > 0 ? `${days} ${days === 1 ? 'dzień' : 'dni'}${hours ? ` ${hours} godz.` : ''}`
    : hours > 0 ? `${hours} godz.${minutes ? ` ${minutes} min` : ''}`
      : `${minutes} min`;
  return diff >= 0 ? `za ${text}` : `${text} temu`;
}

/** Termin heatu/finału z ustawień edycji. */
export function heatVotingWindow(edition: editions, heat: Pick<heats, 'is_final'>): { opensAt: string | null; closesAt: string | null } {
  return heat.is_final
    ? { opensAt: edition.final_voting_opens_at, closesAt: edition.final_voting_closes_at }
    : { opensAt: edition.heats_voting_opens_at, closesAt: edition.heats_voting_closes_at };
}

/** Czy w preselekcji (hub) można jeszcze głosować. */
export function preselectionVotingOpen(submission: Pick<submissions, 'preselection_mode' | 'preselection_closed_at' | 'preselection_voting_closes_at'>, now: number): boolean {
  return submission.preselection_mode === 'hub'
    && !submission.preselection_closed_at
    && (!submission.preselection_voting_closes_at || new Date(submission.preselection_voting_closes_at).getTime() >= now);
}
