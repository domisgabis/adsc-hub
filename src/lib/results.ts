import { supabase } from './supabase';
import { buildEntryViews, chunk, entryLabel, fetchAllRows, loadCountries, type EntryView } from './data';
import { qualifiersFor } from './format';
import type { countries, editions, heat_point_rules, heats, vote_bucket_enum, vote_items, votes } from '../types/database';

export type VoteWithItems = votes & { items: vote_items[] };

export interface MatrixColumn {
  /** id głosu albo „ROTW” / „TELE”. */
  key: string;
  label: string;
  country: countries | null;
  bucket: vote_bucket_enum | 'rotw' | 'tele';
}

export interface StandingRow {
  entry: EntryView;
  jury: number;
  rotw: number;
  tele: number;
  total: number;
  /** Ile razy wpis otrzymał daną liczbę punktów (rozstrzyganie remisów). */
  pointCounts: Map<number, number>;
  cells: Map<string, number>;
  zeroedCells: Set<string>;
  isDsq: boolean;
  /** DNF — kraj wycofał się w tym etapie (bez kary). */
  isDnf: boolean;
  /** DSQ lub DNF — wpis bez punktów, na końcu tabeli. */
  excluded: boolean;
  /** Surowa suma punktów od głosujących spoza heatu (przed przeliczeniem na ROTW). */
  rotwRaw: number;
  qualified: boolean;
  rank: number;
}

export interface HeatStandings {
  heat: heats;
  rows: StandingRow[];
  columns: MatrixColumn[];
  /** Kolumny głosujących spoza heatu (macierz ROTW) — klucze „R:<vote_id>”. */
  rotwColumns: MatrixColumn[];
  /** Kolumny głosów televote w finale — klucze „T:<vote_id>”. */
  teleColumns: MatrixColumn[];
  qualifiersCount: number;
  votesCount: number;
}

const JURY_BUCKETS: vote_bucket_enum[] = ['heat_jury', 'host_jury', 'final_jury'];

export async function loadHeatVotes(heatIds: number[]): Promise<VoteWithItems[]> {
  if (!heatIds.length) return [];
  // Edycja ma ponad 1000 pozycji głosów — bez stronicowania PostgREST obcina
  // wynik i część głosów (zwykle finałowych) by znikała.
  const rows = await fetchAllRows<votes>((from, to) =>
    supabase.from('votes').select('*').in('heat_id', heatIds).order('id').range(from, to));
  if (!rows.length) return [];
  const items = (await Promise.all(chunk(rows.map((vote) => vote.id)).map((ids) =>
    fetchAllRows<vote_items>((from, to) =>
      supabase.from('vote_items').select('*').in('vote_id', ids).order('id').range(from, to))))).flat();
  const byVote = new Map<number, vote_items[]>();
  for (const item of items) byVote.set(item.vote_id, [...(byVote.get(item.vote_id) ?? []), item]);
  return rows.map((vote) => ({
    ...vote,
    items: (byVote.get(vote.id) ?? []).sort((a, b) => a.rank_position - b.rank_position),
  }));
}

/** Wpisy startujące w danym heacie (finał: awansowani + host). */
export function entriesForHeat(heat: heats, entryViews: EntryView[]): EntryView[] {
  const accepted = entryViews.filter((entry) => entry.status === 'accepted');
  if (heat.is_final) return accepted.filter((entry) => entry.qualified_to_final || entry.is_host_entry);
  return accepted.filter((entry) => entry.heat_id === heat.id && !entry.is_host_entry);
}

export function compareByPointCounts(a: Map<number, number>, b: Map<number, number>): number {
  const values = Array.from(new Set([...a.keys(), ...b.keys()])).sort((x, y) => y - x);
  for (const value of values) {
    const diff = (b.get(value) ?? 0) - (a.get(value) ?? 0);
    if (diff) return diff;
  }
  return 0;
}

function bump(map: Map<number, number>, points: number) {
  if (points > 0) map.set(points, (map.get(points) ?? 0) + 1);
}

/**
 * Wyniki heata lub finału.
 * - heat: jury heatu + jury hosta jako osobne kolumny; głosujący spoza heatu
 *   tworzą wspólną macierz, która jest zamieniana na ranking miejsc i punkty
 *   wg heat_point_rules jako jeden dodatkowy juror (ROTW);
 * - finał: JURY (final_jury) + TELE (final_tele) = SUMA;
 * - DSQ/DNF: wpis traci wszystkie punkty; vote_items.zeroed_by_dsq liczone jako 0;
 *   DSQ/DNF z etapu „final” (dsq_stage) zeruje kraj tylko w finale — wynik heatu zostaje;
 * - remisy: w finale wyżej kraj z większym televote, potem (i w heatach)
 *   liczba 12-tek, 10-tek itd.
 */
export function computeHeatStandings(params: {
  heat: heats;
  edition: Pick<editions, 'qualifiers_rule'>;
  entries: EntryView[];
  votes: VoteWithItems[];
  rules: heat_point_rules[];
  countries: Map<number, countries>;
}): HeatStandings {
  const { heat, edition, votes, countries } = params;
  const heatEntries = entriesForHeat(heat, params.entries);
  const heatVotes = votes.filter((vote) => vote.heat_id === heat.id);
  const rules = params.rules.filter((rule) => rule.heat_id === heat.id).sort((a, b) => a.rank_position - b.rank_position);

  const songToEntry = new Map<number, EntryView>();
  for (const entry of heatEntries) for (const song of entry.songs) songToEntry.set(song.id, entry);

  const rows = new Map<number, StandingRow>(heatEntries.map((entry) => [entry.id, {
    entry,
    jury: 0,
    rotw: 0,
    tele: 0,
    total: 0,
    pointCounts: new Map(),
    cells: new Map(),
    zeroedCells: new Set(),
    isDsq: entry.is_dsq && (heat.is_final || entry.dsq_stage !== 'final'),
    isDnf: entry.is_dnf && (heat.is_final || entry.dsq_stage !== 'final'),
    excluded: false,
    rotwRaw: 0,
    qualified: false,
    rank: 0,
  }]));

  const juryVotes = heatVotes
    .filter((vote) => JURY_BUCKETS.includes(vote.vote_bucket))
    .sort((a, b) => (countries.get(a.voter_country_id)?.name ?? '').localeCompare(countries.get(b.voter_country_id)?.name ?? '', 'pl'));
  const columns: MatrixColumn[] = juryVotes.map((vote) => {
    const country = countries.get(vote.voter_country_id) ?? null;
    return {
      key: String(vote.id),
      label: vote.vote_bucket === 'host_jury' ? `${country?.code ?? '?'} (host)` : country?.code ?? '?',
      country,
      bucket: vote.vote_bucket,
    };
  });

  for (const vote of juryVotes) {
    for (const item of vote.items) {
      const entry = songToEntry.get(item.song_id);
      const row = entry ? rows.get(entry.id) : undefined;
      if (!row) continue;
      if (item.zeroed_by_dsq) {
        row.zeroedCells.add(String(vote.id));
        row.cells.set(String(vote.id), 0);
        continue;
      }
      row.cells.set(String(vote.id), item.points_awarded);
      row.jury += item.points_awarded;
      bump(row.pointCounts, item.points_awarded);
    }
  }

  const byCountryName = (a: VoteWithItems, b: VoteWithItems) =>
    (countries.get(a.voter_country_id)?.name ?? '').localeCompare(countries.get(b.voter_country_id)?.name ?? '', 'pl');
  const voteColumn = (prefix: string, vote: VoteWithItems): MatrixColumn => {
    const country = countries.get(vote.voter_country_id) ?? null;
    return { key: `${prefix}:${vote.id}`, label: country?.code ?? '?', country, bucket: vote.vote_bucket };
  };

  // ROTW — jeden dodatkowy juror z macierzy głosów spoza heatu.
  const rotwVotes = heatVotes.filter((vote) => vote.vote_bucket === 'non_heat_voter').sort(byCountryName);
  const rotwColumns = heat.is_final ? [] : rotwVotes.map((vote) => voteColumn('R', vote));
  if (!heat.is_final && rotwVotes.length) {
    const raw = new Map<number, { sum: number; counts: Map<number, number> }>();
    for (const vote of rotwVotes) {
      for (const item of vote.items) {
        const entry = songToEntry.get(item.song_id);
        const row = entry ? rows.get(entry.id) : undefined;
        if (row) {
          row.cells.set(`R:${vote.id}`, item.zeroed_by_dsq ? 0 : item.points_awarded);
          if (item.zeroed_by_dsq) row.zeroedCells.add(`R:${vote.id}`);
          else row.rotwRaw += item.points_awarded;
        }
        if (!entry || item.zeroed_by_dsq) continue;
        const current = raw.get(entry.id) ?? { sum: 0, counts: new Map<number, number>() };
        current.sum += item.points_awarded;
        bump(current.counts, item.points_awarded);
        raw.set(entry.id, current);
      }
    }
    const ranked = Array.from(raw.entries())
      .filter(([entryId, value]) => value.sum > 0 && !rows.get(entryId)?.excluded)
      .sort(([, a], [, b]) => b.sum - a.sum || compareByPointCounts(a.counts, b.counts));
    ranked.forEach(([entryId], index) => {
      const row = rows.get(entryId);
      const points = rules[index]?.points ?? 0;
      if (!row || points <= 0) return;
      row.rotw = points;
      row.cells.set('ROTW', points);
      bump(row.pointCounts, points);
    });
    columns.push({ key: 'ROTW', label: 'ROTW', country: null, bucket: 'rotw' });
  }

  const teleVotes = heat.is_final ? heatVotes.filter((vote) => vote.vote_bucket === 'final_tele').sort(byCountryName) : [];
  const teleColumns = teleVotes.map((vote) => voteColumn('T', vote));
  if (heat.is_final) {
    for (const vote of teleVotes) {
      for (const item of vote.items) {
        const entry = songToEntry.get(item.song_id);
        const row = entry ? rows.get(entry.id) : undefined;
        if (row) {
          row.cells.set(`T:${vote.id}`, item.zeroed_by_dsq ? 0 : item.points_awarded);
          if (item.zeroed_by_dsq) row.zeroedCells.add(`T:${vote.id}`);
        }
        if (!row || item.zeroed_by_dsq) continue;
        row.tele += item.points_awarded;
        bump(row.pointCounts, item.points_awarded);
      }
    }
    for (const row of rows.values()) row.cells.set('TELE', row.tele);
    columns.push({ key: 'TELE', label: 'TELE', country: null, bucket: 'tele' });
  }

  for (const row of rows.values()) {
    row.excluded = row.isDsq || row.isDnf;
    if (row.excluded) {
      row.total = 0;
      row.pointCounts = new Map();
    } else {
      row.total = row.jury + row.rotw + row.tele;
    }
  }

  const sorted = Array.from(rows.values()).sort((a, b) =>
    Number(a.excluded) - Number(b.excluded)
    || b.total - a.total
    || (heat.is_final ? (b.excluded ? 0 : b.tele) - (a.excluded ? 0 : a.tele) : 0)
    || compareByPointCounts(a.pointCounts, b.pointCounts)
    || entryLabel(a.entry).localeCompare(entryLabel(b.entry), 'pl'));

  const eligible = sorted.filter((row) => !row.excluded).length;
  const qualifiersCount = heat.is_final ? 0 : qualifiersFor(edition.qualifiers_rule, heatEntries.length, heat.qualifiers_count);
  let qualifiedSoFar = 0;
  sorted.forEach((row, index) => {
    row.rank = index + 1;
    if (!heat.is_final && !row.excluded && qualifiedSoFar < Math.min(qualifiersCount, eligible)) {
      row.qualified = true;
      qualifiedSoFar += 1;
    }
  });

  return { heat, rows: sorted, columns, rotwColumns, teleColumns, qualifiersCount, votesCount: heatVotes.length };
}

/** Pełny zestaw danych do wyliczenia wyników heatów edycji. */
export async function loadEditionResultsData(editionId: number, heatIds: number[]) {
  const [{ data: entryRows }, votes, { data: ruleRows }] = await Promise.all([
    supabase.from('entries').select('*').eq('edition_id', editionId),
    loadHeatVotes(heatIds),
    heatIds.length
      ? supabase.from('heat_point_rules').select('*').in('heat_id', heatIds)
      : Promise.resolve({ data: [] as heat_point_rules[] }),
  ]);
  const entries = await buildEntryViews(entryRows ?? []);
  const countryIds = [
    ...entries.map((entry) => entry.country_id),
    ...votes.map((vote) => vote.voter_country_id),
  ];
  const countries = await loadCountries(countryIds);
  return { entries, votes, rules: ruleRows ?? [], countries };
}

/**
 * Zwycięzca edycji (pierwsze miejsce w finale) — podpowiedź hosta kolejnej
 * edycji. Zwraca null, gdy finału nie da się jeszcze rozstrzygnąć.
 */
export async function findEditionWinner(edition: editions): Promise<{ userId: string | null; displayName: string | null; countryName: string | null } | null> {
  const { data: finalHeat } = await supabase
    .from('heats')
    .select('*')
    .eq('edition_id', edition.id)
    .eq('is_final', true)
    .maybeSingle();
  if (!finalHeat) return null;
  try {
    const data = await loadEditionResultsData(edition.id, [finalHeat.id]);
    const standings = computeHeatStandings({ heat: finalHeat, edition, ...data });
    const winner = standings.rows.find((row) => !row.excluded && row.total > 0);
    if (!winner) return null;
    return {
      userId: winner.entry.user_id,
      displayName: winner.entry.displayName,
      countryName: winner.entry.country?.name ?? null,
    };
  } catch {
    return null;
  }
}

/** Głosujący, od których wymagany był głos w danym heacie. */
export function requiredVoters(heat: heats, edition: Pick<editions, 'host_user_id'>, entries: EntryView[]): string[] {
  // Kraj, który wycofał się (DNF), nie musi głosować w etapie wycofania ani później.
  const accepted = entries.filter((entry) => entry.status === 'accepted'
    && !(entry.is_dnf && (heat.is_final || entry.dsq_stage !== 'final')));
  const users = heat.is_final
    ? accepted.map((entry) => entry.user_id)
    : [
      ...accepted.filter((entry) => entry.heat_id === heat.id && !entry.is_host_entry).map((entry) => entry.user_id),
      ...(edition.host_user_id ? [edition.host_user_id] : []),
    ];
  return Array.from(new Set(users.filter((id): id is string => Boolean(id))));
}

/**
 * Id zwycięskich wpisów (1. miejsce w finale) dla edycji z opublikowanymi
 * wynikami finału — do etykiety „Zwycięzca” w historii startów. Nieopublikowane
 * finały są pomijane, żeby nie zdradzić wyniku przed ogłoszeniem.
 */
export async function loadWinnerEntryIds(editionList: editions[]): Promise<Set<number>> {
  const winners = new Set<number>();
  if (!editionList.length) return winners;
  const { data: finals } = await supabase
    .from('heats')
    .select('*')
    .in('edition_id', editionList.map((edition) => edition.id))
    .eq('is_final', true);
  const byId = new Map(editionList.map((edition) => [edition.id, edition]));
  await Promise.all((finals ?? []).map(async (finalHeat) => {
    const edition = byId.get(finalHeat.edition_id);
    if (!edition || !(finalHeat.results_published || edition.status === 'results_published')) return;
    try {
      const data = await loadEditionResultsData(edition.id, [finalHeat.id]);
      const standings = computeHeatStandings({ heat: finalHeat, edition, ...data });
      const winner = standings.rows.find((row) => !row.excluded && row.total > 0);
      if (winner) winners.add(winner.entry.id);
    } catch {
      // Brak wyniku jednej edycji nie blokuje pozostałych.
    }
  }));
  return winners;
}

/** Zwycięskie wpisy spośród podanych — sprawdza tylko edycje, w których wpis był w finale. */
export function loadWinnersForEntries(entries: EntryView[], editionMap: Map<number, editions>): Promise<Set<number>> {
  const finalEditionIds = new Set(entries
    .filter((entry) => entry.status === 'accepted' && (entry.qualified_to_final || entry.is_host_entry) && !entry.is_dsq && !entry.is_dnf)
    .map((entry) => entry.edition_id));
  const editionList = Array.from(finalEditionIds)
    .map((editionId) => editionMap.get(editionId))
    .filter((edition): edition is editions => Boolean(edition));
  return loadWinnerEntryIds(editionList);
}
