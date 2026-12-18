import { useCallback, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import {
  buildEntryViews, loadArtistRefsForSongs, loadCountries, loadEditionsMap, loadProfileNames,
  type ArtistRef, type EntryView,
} from '../lib/data';
import { buildSubmissionViews, type SubmissionSongView, type SubmissionView } from '../lib/submissions';
import { editionName, errorMessage, youtubeId } from '../lib/format';
import { computeHeatStandings, entriesForHeat, loadEditionResultsData, type HeatStandings, type MatrixColumn, type StandingRow } from '../lib/results';
import { Card, Flag, Loading, Notice } from '../components/ui';
import { ArtistLinks, EditInDatabaseLink, EditionLink, ParticipantBadge, SongLink } from '../components/links';
import { useReportSource } from '../hooks/useReportSource';
import type { countries, editions, entry_songs, heats } from '../types/database';

type StageResult = { standings: HeatStandings; row: StandingRow; published: boolean };

type ContestSection = { kind: 'contest'; song: entry_songs; entry: EntryView; edition: editions; stages: StageResult[] };

type PreselectionSection = {
  kind: 'preselection';
  /** Ta piosenka jako kandydatka tej preselekcji. */
  candidate: SubmissionSongView;
  submission: SubmissionView;
  edition: editions;
  /** Kraje, które głosowały na tę piosenkę (tylko głosowanie w hubie). */
  voters: countries[];
};

type Participant = Pick<EntryView, 'user_id' | 'country' | 'country_id' | 'displayName'>;

type PageData = {
  song: entry_songs;
  artists: ArtistRef[];
  contests: ContestSection[];
  preselections: PreselectionSection[];
};

const normalizeTitle = (title: string) => title.toLocaleLowerCase('pl').replace(/\s+/g, ' ').trim();
const artistKey = (artists: ArtistRef[]) => artists.map((artist) => artist.id).sort((a, b) => a - b).join(',');

/**
 * Wszystkie wystąpienia tej samej piosenki (np. przegrana w preselekcji, a
 * potem start w innej edycji lub z innego kraju). Ta sama piosenka = ten sam
 * film na YouTube albo ten sam tytuł i zestaw artystów.
 */
async function findOccurrences(song: entry_songs, artists: ArtistRef[]): Promise<entry_songs[]> {
  const videoId = youtubeId(song.youtube_url);
  const [{ data: byTitle }, { data: byVideo }] = await Promise.all([
    supabase.from('entry_songs').select('*').ilike('title', song.title.replace(/[\\%_]/g, (char) => `\\${char}`)),
    videoId
      ? supabase.from('entry_songs').select('*').ilike('youtube_url', `%${videoId}%`)
      : Promise.resolve({ data: [] as entry_songs[] }),
  ]);
  const rows = new Map<number, entry_songs>([[song.id, song]]);
  for (const row of byVideo ?? []) if (youtubeId(row.youtube_url) === videoId) rows.set(row.id, row);
  const titleMatches = (byTitle ?? []).filter((row) => !rows.has(row.id) && normalizeTitle(row.title) === normalizeTitle(song.title));
  if (titleMatches.length) {
    const refs = await loadArtistRefsForSongs(titleMatches.map((row) => row.id));
    const key = artistKey(artists);
    for (const row of titleMatches) if (key && artistKey(refs.get(row.id) ?? []) === key) rows.set(row.id, row);
  }
  return Array.from(rows.values());
}

export function SongPage() {
  const { id } = useParams();
  const { profile } = useAuthAndProfile();
  const isAdmin = can.seeLiveVotes(profile?.role);
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
    try {
      const songId = Number(id);
      const { data: song } = Number.isInteger(songId)
        ? await supabase.from('entry_songs').select('*').eq('id', songId).maybeSingle()
        : { data: null };
      if (!song) throw new Error('Nie znaleziono piosenki.');
      const artists = (await loadArtistRefsForSongs([song.id])).get(song.id) ?? [];

      const occurrences = await findOccurrences(song, artists);
      const entryIds = Array.from(new Set(occurrences.flatMap((row) => (row.entry_id != null ? [row.entry_id] : []))));
      const [{ data: entryRows }, { data: candidateRows }] = await Promise.all([
        entryIds.length ? supabase.from('entries').select('*').in('id', entryIds) : Promise.resolve({ data: [] }),
        supabase.from('submission_songs').select('submission_id').in('song_id', occurrences.map((row) => row.id)).eq('song_role', 'preselection_candidate'),
      ]);
      const submissionIds = Array.from(new Set((candidateRows ?? []).map((row) => row.submission_id)));
      const { data: submissionRows } = submissionIds.length
        ? await supabase.from('submissions').select('*').in('id', submissionIds).eq('kind', 'preselection').not('preselection_closed_at', 'is', null)
        : { data: [] };
      const [entryViews, submissionViews, editionMap] = await Promise.all([
        buildEntryViews(entryRows ?? []),
        buildSubmissionViews(submissionRows ?? []),
        loadEditionsMap([...(entryRows ?? []).map((row) => row.edition_id), ...(submissionRows ?? []).map((row) => row.edition_id)]),
      ]);
      const entryById = new Map(entryViews.map((entry) => [entry.id, entry]));
      const occurrenceIds = new Set(occurrences.map((row) => row.id));

      const contests: ContestSection[] = [];
      for (const occurrence of occurrences) {
        const entry = occurrence.entry_id != null ? entryById.get(occurrence.entry_id) : undefined;
        const edition = entry ? editionMap.get(entry.edition_id) : undefined;
        if (!entry || !edition || !occurrence.is_approved_for_edition || entry.status !== 'accepted') continue;
        const view = { ...entry, song: occurrence };
        contests.push({ kind: 'contest', song: occurrence, entry: view, edition, stages: await loadStages(view, edition, isAdmin) });
      }
      const preselections: PreselectionSection[] = [];
      for (const submission of submissionViews) {
        const edition = editionMap.get(submission.edition_id);
        const candidate = submission.candidates.find((item) => item.song_id != null && occurrenceIds.has(item.song_id));
        if (!edition || !candidate) continue;
        preselections.push({ kind: 'preselection', candidate, submission, edition, voters: await loadPreselectionVoters(submission, candidate) });
      }
      const byEdition = (a: { edition: editions }, b: { edition: editions }) => b.edition.edition_number - a.edition.edition_number;
      setData({ song, artists, contests: contests.sort(byEdition), preselections: preselections.sort(byEdition) });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id, isAdmin]);

  useLoad(load);
  useReportSource(data
    ? `Strona piosenki: ${data.song.title}${data.artists.length ? ` — ${data.artists.map((artist) => artist.name).join(', ')}` : ''}`
    : null);

  if (error) return <Notice tone="warning">{error} <Link to="/database" className="underline">Archiwum</Link></Notice>;
  if (!data) return <Loading label="Wczytywanie piosenki..." />;

  const { song, artists, contests, preselections } = data;
  const videoId = youtubeId(song.youtube_url);
  const spotifyUrl = song.spotify_url
    ?? `https://open.spotify.com/search/${encodeURIComponent(`${song.title} ${artists.map((artist) => artist.name).join(' ')}`.trim())}`;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wstecz</button>
        <EditInDatabaseLink kind="song" id={song.id} />
      </div>

      <section className="adsc-card adsc-glow-border grid gap-6 rounded-2xl p-6 lg:grid-cols-[1fr_1.15fr] lg:items-center">
        <div className="min-w-0 space-y-4">
          <div>
            <h1 className="text-3xl font-extrabold leading-tight text-white sm:text-4xl">{song.title}</h1>
            <div className="mt-2 text-lg text-slate-200"><ArtistLinks artists={artists} fallback="Nieznany artysta" /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            {song.youtube_url && (
              <a href={song.youtube_url} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 py-2 text-sm font-bold text-rose-100 transition hover:bg-rose-500/25">
                <ExternalLink className="h-4 w-4" /> YouTube
              </a>
            )}
            <a href={spotifyUrl} target="_blank" rel="noreferrer"
              title={song.spotify_url ? undefined : 'Brak linku — wyszukiwanie w Spotify'}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-sm font-bold text-emerald-100 transition hover:bg-emerald-500/25">
              <ExternalLink className="h-4 w-4" /> Spotify{!song.spotify_url && <span className="text-xs font-normal text-emerald-200/70">(szukaj)</span>}
            </a>
          </div>
        </div>
        {videoId ? (
          <div className="aspect-video overflow-hidden rounded-xl border border-white/10 bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${videoId}`}
              title={song.title}
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="h-full w-full"
            />
          </div>
        ) : (
          <div className="flex aspect-video items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm text-slate-500">Brak teledysku</div>
        )}
      </section>

      {contests.map((section) => <ContestBlock key={`c-${section.song.id}`} section={section} />)}
      {preselections.map((section) => <PreselectionBlock key={`p-${section.candidate.id}`} section={section} />)}
      {!contests.length && !preselections.length && (
        <Card><p className="text-sm text-slate-400">Ta piosenka nie wzięła jeszcze udziału w konkursie ani w preselekcjach.</p></Card>
      )}
    </div>
  );
}

async function loadStages(entry: EntryView, edition: editions, isAdmin: boolean): Promise<StageResult[]> {
  const { data: heatRows } = await supabase.from('heats').select('*').eq('edition_id', edition.id).order('heat_number');
  const published = (heat: heats) => heat.results_published || edition.status === 'results_published';
  const visible = (heatRows ?? []).filter((heat) => isAdmin || published(heat));
  if (!visible.length) return [];
  const results = await loadEditionResultsData(edition.id, visible.map((heat) => heat.id));
  return visible
    .filter((heat) => entriesForHeat(heat, results.entries).some((item) => item.id === entry.id))
    .flatMap((heat) => {
      const standings = computeHeatStandings({ heat, edition, ...results });
      const row = standings.rows.find((item) => item.entry.id === entry.id);
      return row && standings.votesCount > 0 ? [{ standings, row, published: published(heat) }] : [];
    })
    .sort((a, b) => Number(b.standings.heat.is_final) - Number(a.standings.heat.is_final));
}

async function loadPreselectionVoters(submission: SubmissionView, candidate: SubmissionSongView): Promise<countries[]> {
  if (submission.preselection_mode !== 'hub') return [];
  const { data: votes } = await supabase.from('preselection_votes').select('voter_user_id').eq('submission_song_id', candidate.id);
  const profiles = await loadProfileNames((votes ?? []).map((vote) => vote.voter_user_id));
  const countryIds = Array.from(profiles.values()).map((item) => item.country_id).filter((value): value is number => value != null);
  const countryMap = countryIds.length ? await loadCountries(countryIds) : new Map<number, countries>();
  return countryIds.map((countryId) => countryMap.get(countryId)).filter((item): item is countries => !!item)
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

function SectionHeader({ edition, entry, subtitle }: { edition: editions; entry: Participant; subtitle?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-white/10 pb-3">
      <div>
        <h2 className="text-2xl font-extrabold text-white">
          <EditionLink editionId={edition.id}>{editionName(edition.edition_number)}</EditionLink>
        </h2>
        {subtitle && <div className="mt-0.5 text-sm text-slate-400">{subtitle}</div>}
      </div>
      <ParticipantBadge userId={entry.user_id} country={entry.country} countryId={entry.country_id} displayName={entry.displayName} className="text-sm text-slate-200" />
    </div>
  );
}

function ContestBlock({ section }: { section: ContestSection }) {
  const { entry, edition, stages } = section;
  return (
    <section className="adsc-card space-y-4 rounded-2xl p-5">
      <SectionHeader edition={edition} entry={entry} subtitle={entry.is_host_entry ? 'Edycja • Piosenka hosta' : 'Edycja'} />
      {(entry.is_dsq || entry.is_dnf) && (
        <Notice tone={entry.is_dsq ? 'danger' : 'info'}>{entry.is_dsq ? 'DSQ' : 'DNF'}{entry.dsq_reason ? `: ${entry.dsq_reason}` : ''}</Notice>
      )}
      {stages.map((stage) => <StageCard key={stage.standings.heat.id} {...stage} />)}
      {!stages.length && <p className="text-sm text-slate-400">Wyniki tej edycji nie zostały jeszcze opublikowane.</p>}
    </section>
  );
}

function StageCard({ standings, row, published }: StageResult) {
  const { heat, columns, rotwColumns, teleColumns } = standings;
  const place = row.excluded ? (row.isDsq ? 'DSQ' : 'DNF') : <>{row.rank}. <OutOf total={standings.rows.length} /></>;
  const juryColumns = columns.filter((column) => column.bucket !== 'rotw' && column.bucket !== 'tele');
  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-bold text-white">
          {heat.is_final && row.rank === 1 && !row.excluded && <Trophy className="h-5 w-5 text-amber-300" />}
          {heat.name}
          {!published && <span className="text-xs font-normal text-amber-300">niepubliczne</span>}
        </h3>
        {!heat.is_final && !row.excluded && (
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${row.qualified ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 text-slate-300'}`}>
            {row.qualified ? 'Awans do finału' : 'Bez awansu'}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Miejsce" value={place} highlight />
        <Stat label="Punkty razem" value={row.total} />
        <Stat label="Jury" value={row.jury} />
        {heat.is_final ? <Stat label="Televote" value={row.tele} /> : <Stat label="ROTW" value={row.rotw} />}
      </div>
      <PointsFrom title="Jury" columns={juryColumns} row={row} />
      {heat.is_final
        ? <PointsFrom title="Televote" columns={teleColumns} row={row} />
        : <PointsFrom title={`ROTW (głosy spoza heatu: ${row.rotwRaw} pkt)`} columns={rotwColumns} row={row} />}
    </div>
  );
}

function PointsFrom({ title, columns, row }: { title: string; columns: MatrixColumn[]; row: StandingRow }) {
  const received = columns
    .map((column) => ({ column, points: row.cells.get(column.key) ?? 0 }))
    .filter((item) => item.points > 0)
    .sort((a, b) => b.points - a.points || (a.column.country?.name ?? '').localeCompare(b.column.country?.name ?? '', 'pl'));
  if (!columns.length) return null;
  return (
    <div>
      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Punkty od — {title}</h4>
      {received.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {received.map(({ column, points }) => (
            <span key={column.key} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200" title={column.country?.name ?? column.label}>
              {column.country ? <Flag country={column.country} className="h-3 w-4" /> : null}
              <span className="text-slate-400">{column.country?.code ?? column.label}</span>
              <span className={`font-bold ${points >= 10 ? 'text-amber-200' : 'text-white'}`}>{points}</span>
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-xs text-slate-500">Brak punktów.</p>
      )}
    </div>
  );
}

function PreselectionBlock({ section }: { section: PreselectionSection }) {
  const { candidate, submission, edition, voters } = section;
  const name = submission.preselection_name || `Preselekcja ${submission.country?.name ?? ''}`.trim();
  const hub = submission.preselection_mode === 'hub';
  const pointsLabel = hub ? 'gł.' : 'pkt';
  const won = candidate.preselection_place === 1;
  return (
    <section className="adsc-card space-y-4 rounded-2xl p-5">
      <SectionHeader edition={edition} entry={submission}
        subtitle={<><span className="font-semibold text-violet-200">{name}</span> <span className="text-xs">• {hub ? 'głosowanie w hubie' : 'preselekcja zewnętrzna'}</span></>} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Miejsce" value={candidate.preselection_place ? <>{candidate.preselection_place}. <OutOf total={submission.candidates.length} /></> : '—'} highlight />
        <Stat label={hub ? 'Głosy' : 'Punkty'} value={candidate.preselection_points ?? '—'} />
        <Stat label="Kandydatek" value={submission.candidates.length} />
        <Stat label="Wynik" value={won ? 'Zwycięstwo' : 'Odpadła'} />
      </div>
      {hub && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Głosy od</h4>
          {voters.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {voters.map((country, index) => (
                <span key={`${country.id}-${index}`} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200" title={country.name}>
                  <Flag country={country} className="h-3 w-4" /> <span className="text-slate-400">{country.code}</span>
                </span>
              ))}
            </div>
          ) : <p className="mt-1 text-xs text-slate-500">Brak głosów.</p>}
        </div>
      )}
      <div>
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">Stawka preselekcji</h4>
        <ol className="mt-2 space-y-1">
          {submission.candidates.map((item) => (
            <li key={item.id} className={`flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm ${item.id === candidate.id ? 'border border-cyan-400/30 bg-cyan-500/10' : 'bg-white/[0.03]'}`}>
              <span className="w-6 text-right font-bold text-slate-400">{item.preselection_place ?? '—'}.</span>
              <span className="min-w-0 flex-1 truncate">
                {item.song_id ? <SongLink songId={item.song_id} className="font-semibold text-white">{item.title}</SongLink> : <span className="font-semibold text-white">{item.title}</span>}
                <span className="text-slate-400"> — <ArtistLinks artists={item.artists} fallback="?" /></span>
              </span>
              {item.preselection_place === 1 && <Trophy className="h-4 w-4 shrink-0 text-amber-300" aria-label="Zwyciężczyni" />}
              {item.preselection_points != null && <span className="shrink-0 font-bold text-cyan-100">{item.preselection_points} {pointsLabel}</span>}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function OutOf({ total }: { total: number }) {
  return <span className="text-sm font-semibold text-cyan-300">/{total}</span>;
}

function Stat({ label, value, highlight = false }: { label: string; value: ReactNode; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${highlight ? 'border-cyan-400/30 bg-cyan-500/10' : 'border-white/10 bg-white/5'}`}>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="text-xl font-extrabold text-white">{value}</div>
    </div>
  );
}
