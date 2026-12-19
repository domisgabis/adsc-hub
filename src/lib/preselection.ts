import type { countries, preselection_votes } from '../types/database';
import type { SubmissionSongView, SubmissionView } from './submissions';

/** Głosujący w preselekcji — kolumna macierzy. */
export interface PreselectionVoter {
  userId: string;
  displayName: string | null;
  country: countries | null;
  /** Kod kraju albo początek nicku, gdy kraju brak. */
  label: string;
}

export interface PreselectionRow {
  song: SubmissionSongView;
  total: number;
  /** Liczba głosów na 1., 2., ... miejscu — do rozstrzygania remisów. */
  rankCounts: number[];
  /** userId głosującego → punkty. */
  cells: Map<string, number>;
  place: number;
}

export interface PreselectionStandings {
  voters: PreselectionVoter[];
  rows: PreselectionRow[];
  /** Kandydaci ex aequo na 1. miejscu (przed rozstrzygnięciem przez organizatora). */
  leaders: SubmissionSongView[];
}

/** Domyślna skala dla n kandydatów: 12, 10, 8, 7, ... (maks. 10 pozycji). */
export function defaultPreselectionPoints(candidates: number): number[] {
  return [12, 10, 8, 7, 6, 5, 4, 3, 2, 1].slice(0, Math.max(1, Math.min(10, candidates)));
}

export function formatPointsScale(points: number[] | null | undefined): string {
  return points?.length ? points.join(', ') : '—';
}

/** Parsuje „3, 2, 1” / „3 2 1” do tablicy; null, gdy wpis jest niepoprawny. */
export function parsePointsScale(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length || parts.length > 50) return null;
  const values = parts.map(Number);
  if (values.some((value) => !Number.isInteger(value) || value < 0) || !values.some((value) => value > 0)) return null;
  return values;
}

function compareRankCounts(a: number[], b: number[]): number {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (b[index] ?? 0) - (a[index] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * Wyniki preselekcji z głosów: suma punktów, remis — więcej głosów na 1.
 * miejscu, potem na 2. itd. (jak w close_preselection). Po zamknięciu
 * kolejność i miejsca pochodzą z zapisanych wyników.
 */
export function computePreselectionStandings(
  submission: SubmissionView,
  votes: preselection_votes[],
  voterInfo: Map<string, { displayName: string | null; country: countries | null }>,
): PreselectionStandings {
  const own = votes.filter((vote) => vote.submission_id === submission.id);
  const firstVote = new Map<string, string>();
  for (const vote of own) {
    const seen = firstVote.get(vote.voter_user_id);
    if (!seen || vote.created_at < seen) firstVote.set(vote.voter_user_id, vote.created_at);
  }
  const voters: PreselectionVoter[] = [...firstVote.keys()].map((userId) => {
    const info = voterInfo.get(userId);
    return {
      userId,
      displayName: info?.displayName ?? null,
      country: info?.country ?? null,
      label: info?.country?.code ?? (info?.displayName ?? '?').slice(0, 3),
    };
  }).sort((a, b) => firstVote.get(a.userId)!.localeCompare(firstVote.get(b.userId)!) || a.label.localeCompare(b.label, 'pl'));

  const positions = Math.max(1, submission.preselection_points?.length ?? 0, ...own.map((vote) => vote.rank_position));
  const rows: PreselectionRow[] = submission.candidates.map((song) => {
    const mine = own.filter((vote) => vote.submission_song_id === song.id);
    const rankCounts = Array.from({ length: positions }, (_, index) => mine.filter((vote) => vote.rank_position === index + 1).length);
    return {
      song,
      total: mine.reduce((sum, vote) => sum + vote.points, 0),
      rankCounts,
      cells: new Map(mine.map((vote) => [vote.voter_user_id, vote.points])),
      place: 0,
    };
  });

  const closed = Boolean(submission.preselection_closed_at);
  const compare = (a: PreselectionRow, b: PreselectionRow) => b.total - a.total || compareRankCounts(a.rankCounts, b.rankCounts);
  if (closed) {
    rows.sort((a, b) => (a.song.preselection_place ?? 999) - (b.song.preselection_place ?? 999) || compare(a, b));
    for (const row of rows) {
      row.place = row.song.preselection_place ?? 0;
      // Zapisany wynik jest rozstrzygający (także dla preselekcji spoza huba, bez głosów).
      if (row.song.preselection_points != null) row.total = Number(row.song.preselection_points);
    }
  } else {
    rows.sort((a, b) => compare(a, b) || a.song.title.localeCompare(b.song.title, 'pl'));
    rows.forEach((row, index) => {
      row.place = index > 0 && compare(rows[index - 1], row) === 0 ? rows[index - 1].place : index + 1;
    });
  }
  return { voters, rows, leaders: rows.filter((row) => row.place === 1).map((row) => row.song) };
}

export function preselectionTitle(submission: SubmissionView): string {
  return submission.preselection_name || `Preselekcje — ${submission.country?.name ?? '?'}`;
}
