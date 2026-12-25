import { supabase } from './supabase';
import { isBannedFor } from './data';
import { isAtLeast } from './format';
import type { edition_status_enum, editions, heats, submissions } from '../types/database';

// ---------------------------------------------------------------------------
// Nawigacja strony edycji
// ---------------------------------------------------------------------------

/**
 * Zakładki strony edycji. Kolejność jest stała (chronologia konkursu);
 * zakładka pojawia się dopiero, gdy ma sens na danym etapie.
 */
export type EditionTab = 'start' | 'submit' | 'preselections' | 'ranking' | 'heats' | 'final' | 'bookmaker' | 'manage';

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

export const STAGE_STEPS: Array<{ label: string; statuses: edition_status_enum[] }> = [
  { label: 'Zgłoszenia', statuses: ['draft', 'submissions_open'] },
  { label: 'Weryfikacja', statuses: ['submissions_review'] },
  { label: 'Heaty', statuses: ['heats_draw', 'heats_voting', 'heats_show'] },
  { label: 'Finał', statuses: ['final_draw', 'final_voting', 'final_show'] },
  { label: 'Wyniki', statuses: ['results_published'] },
];

export function stageStepIndex(status: edition_status_enum): number {
  return STAGE_STEPS.findIndex((step) => step.statuses.includes(status));
}

/** Krótki opis tego, co dzieje się na danym etapie. */
export const STAGE_DESCRIPTIONS: Record<edition_status_enum, string> = {
  draft: 'Edycja jest w przygotowaniu — zgłoszenia jeszcze nie ruszyły.',
  submissions_open: 'Trwa przyjmowanie zgłoszeń i głosowania w preselekcjach.',
  submissions_review: 'Zgłoszenia są zamknięte i weryfikowane. Możesz już układać ranking edycji.',
  heats_draw: 'Trwa losowanie heatów. Przygotuj rankingi heatów przed startem głosowania.',
  heats_voting: 'Trwa głosowanie w heatach.',
  heats_show: 'Głosowanie w heatach zakończone — czas na show wyników.',
  final_draw: 'Trwa ustalanie kolejności w finale.',
  final_voting: 'Trwa głosowanie w finale.',
  final_show: 'Głosowanie w finale zakończone — czas na show wyników.',
  results_published: 'Edycja zakończona — wyniki są opublikowane.',
};

export type Deadline = { label: string; at: string };

function future(iso: string | null, now: number): boolean {
  return Boolean(iso && new Date(iso).getTime() > now);
}

/** Najważniejszy termin bieżącego etapu (do odliczania w nagłówku). */
export function stageDeadline(edition: editions, now: number): Deadline | null {
  const pick = (...keys: MilestoneKey[]): Deadline | null => {
    const found = EDITION_MILESTONES.find(({ key }) => keys.includes(key) && future(edition[key], now));
    return found ? { label: found.label, at: edition[found.key]! } : null;
  };
  switch (edition.status) {
    case 'draft':
    case 'submissions_open':
      return pick('submissions_opens_at', 'submissions_closes_at');
    case 'submissions_review':
    case 'heats_draw':
      return pick('heats_voting_opens_at', 'heats_voting_closes_at');
    case 'heats_voting':
      return pick('heats_voting_closes_at', 'heats_show_at');
    case 'heats_show':
    case 'final_draw':
      return pick('heats_show_at', 'final_voting_opens_at', 'final_voting_closes_at');
    case 'final_voting':
      return pick('final_voting_closes_at', 'final_show_at');
    case 'final_show':
      return pick('final_show_at', 'results_published_at');
    default:
      return null;
  }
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

// ---------------------------------------------------------------------------
// Zadania uczestnika
// ---------------------------------------------------------------------------

export type EditionTodo = { label: string; done: boolean; tab: EditionTab; sub?: number; deadline?: string | null };

/** Lista „co mam teraz zrobić” w edycji — na stronie głównej i w zakładce Start. */
export async function loadEditionTodos(
  edition: editions,
  userId: string,
  profile: Parameters<typeof isBannedFor>[0],
): Promise<EditionTodo[]> {
  const now = Date.now();
  const [{ data: heatRows }, { data: mySubs }, { data: rankings }, { data: odds }, { data: preselections }] = await Promise.all([
    supabase.from('heats').select('*').eq('edition_id', edition.id).order('heat_number'),
    supabase.from('submissions').select('*').eq('edition_id', edition.id).eq('user_id', userId),
    supabase.from('user_rankings').select('id,scope,heat_id').eq('edition_id', edition.id).eq('user_id', userId),
    supabase.from('bookmaker_odds').select('id').eq('edition_id', edition.id).eq('voter_user_id', userId).limit(1),
    edition.status === 'submissions_open' || edition.status === 'submissions_review'
      ? supabase.from('submissions').select('*').eq('edition_id', edition.id).eq('kind', 'preselection').eq('status', 'accepted')
      : Promise.resolve({ data: [] as submissions[] }),
  ]);
  const heatList = heatRows ?? [];
  const openHeats = heatList.filter((heat) => heat.voting_open);
  const openPreselections = (preselections ?? []).filter((item) => preselectionVotingOpen(item, now));
  const [{ data: myVotes }, { data: myPreselectionVotes }] = await Promise.all([
    openHeats.length
      ? supabase.from('votes').select('heat_id').eq('voter_user_id', userId).in('heat_id', openHeats.map((heat) => heat.id))
      : Promise.resolve({ data: [] as Array<{ heat_id: number }> }),
    openPreselections.length
      ? supabase.from('preselection_votes').select('submission_id').eq('voter_user_id', userId).in('submission_id', openPreselections.map((item) => item.id))
      : Promise.resolve({ data: [] as Array<{ submission_id: number }> }),
  ]);

  const list: EditionTodo[] = [];
  const banned = isBannedFor(profile, edition.edition_number);
  const mine = (mySubs ?? []).find((item) => item.kind !== 'preselection_winner') ?? null;
  const myWinner = mine ? (mySubs ?? []).find((item) => item.parent_submission_id === mine.id) ?? null : null;

  if (edition.status === 'submissions_open' && !banned) {
    list.push({
      label: mine ? 'Twoje zgłoszenie' : 'Wyślij zgłoszenie do edycji',
      done: Boolean(mine && (mine.status === 'submitted' || mine.status === 'accepted')),
      tab: 'submit',
      deadline: edition.submissions_closes_at,
    });
  }
  if (mine?.kind === 'preselection' && mine.status === 'accepted' && (edition.status === 'submissions_open' || edition.status === 'submissions_review')) {
    if (!mine.preselection_closed_at) {
      list.push({
        label: mine.preselection_mode ? 'Zamknij swoje preselekcje i ogłoś zwycięzcę' : 'Wybierz sposób przeprowadzenia swoich preselekcji',
        done: false,
        tab: 'submit',
        deadline: mine.preselection_voting_closes_at,
      });
    } else {
      list.push({
        label: 'Zgłoś zwycięzcę swoich preselekcji',
        done: Boolean(myWinner && (myWinner.status === 'submitted' || myWinner.status === 'accepted')),
        tab: 'submit',
      });
    }
  }
  if (openPreselections.length && !banned) {
    const voted = new Set((myPreselectionVotes ?? []).map((vote) => vote.submission_id));
    const deadlines = openPreselections.map((item) => item.preselection_voting_closes_at).filter((at): at is string => Boolean(at)).sort();
    list.push({
      label: `Zagłosuj w preselekcjach (${voted.size}/${openPreselections.length})`,
      done: voted.size >= openPreselections.length,
      tab: 'preselections',
      deadline: deadlines[0] ?? null,
    });
  }
  if (isAtLeast(edition.status, 'submissions_review')) {
    list.push({
      label: 'Ułóż ranking całej edycji',
      done: (rankings ?? []).some((ranking) => ranking.scope === 'edition'),
      tab: 'ranking',
    });
  }
  for (const heat of openHeats) {
    list.push({
      label: `Oddaj głos — ${heat.name}`,
      done: (myVotes ?? []).some((vote) => vote.heat_id === heat.id),
      tab: heat.is_final ? 'final' : 'heats',
      sub: heat.is_final ? undefined : heat.id,
      deadline: heatVotingWindow(edition, heat).closesAt,
    });
  }
  if (edition.bookmaker_open && !edition.bookmaker_published) {
    list.push({ label: 'Obstaw bukmacherkę', done: (odds?.length ?? 0) > 0, tab: 'bookmaker' });
  }
  if (edition.status === 'results_published') {
    list.push({ label: 'Sprawdź wyniki finału', done: false, tab: 'final' });
  }
  return list;
}
