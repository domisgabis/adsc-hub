import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Music2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { buildEntryViews, entryArtistRefs, entryOutcome, type EntryView } from '../lib/data';
import { editionName, errorMessage, SELECTION_LABELS, SONG_ROLE_LABELS, youtubeAtTimestamp, youtubeId } from '../lib/format';
import { computeHeatStandings, entriesForHeat, loadEditionResultsData, type HeatStandings, type StandingRow } from '../lib/results';
import { buttonClass } from '../lib/styles';
import { Card, Flag, Loading, Notice } from '../components/ui';
import { ArtistLinks, EditionLink, ParticipantBadge, SongCredit } from '../components/links';
import type { editions, entry_songs, heats } from '../types/database';

type StageResult = { standings: HeatStandings; row: StandingRow; published: boolean };

type PageData = {
  song: entry_songs;
  entry: EntryView;
  edition: editions | null;
  stages: StageResult[];
};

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
      const [{ data: entryRow }] = await Promise.all([supabase.from('entries').select('*').eq('id', song.entry_id).maybeSingle()]);
      if (!entryRow) throw new Error('Nie znaleziono zgłoszenia tej piosenki.');
      const [[entry], { data: edition }, { data: heatRows }] = await Promise.all([
        buildEntryViews([entryRow]),
        supabase.from('editions').select('*').eq('id', entryRow.edition_id).maybeSingle(),
        supabase.from('heats').select('*').eq('edition_id', entryRow.edition_id).order('heat_number'),
      ]);

      // Wyniki etapów — tylko dla piosenki konkursowej i opublikowanych heatów (admin widzi wszystkie).
      let stages: StageResult[] = [];
      const published = (heat: heats) => heat.results_published || edition?.status === 'results_published';
      const visible = (heatRows ?? []).filter((heat) => isAdmin || published(heat));
      if (edition && song.is_approved_for_edition && entryRow.status === 'accepted' && visible.length) {
        const results = await loadEditionResultsData(edition.id, visible.map((heat) => heat.id));
        stages = visible
          .filter((heat) => entriesForHeat(heat, results.entries).some((item) => item.id === entry.id))
          .flatMap((heat) => {
            const standings = computeHeatStandings({ heat, edition, ...results });
            const row = standings.rows.find((item) => item.entry.id === entry.id);
            return row && standings.votesCount > 0 ? [{ standings, row, published: published(heat) }] : [];
          })
          .sort((a, b) => Number(b.standings.heat.is_final) - Number(a.standings.heat.is_final));
      }
      setData({ song, entry: { ...entry, song }, edition: edition ?? null, stages });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id, isAdmin]);

  useLoad(load);

  if (error) return <Notice tone="warning">{error} <Link to="/database" className="underline">Baza piosenek</Link></Notice>;
  if (!data) return <Loading label="Wczytywanie piosenki..." />;

  const { song, entry, edition, stages } = data;
  const artists = entryArtistRefs(entry, song);
  const videoId = youtubeId(song.youtube_url);
  const otherSongs = entry.songs.filter((item) => item.id !== song.id);
  const outcome = entryOutcome(entry);
  const inContest = song.is_approved_for_edition;

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wstecz</button>
      <section className="adsc-card adsc-glow-border rounded-2xl p-6">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500/30 to-cyan-500/30"><Music2 className="h-7 w-7 text-white" /></div>
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-extrabold text-white">{song.title}</h1>
            <div className="mt-1 text-base text-slate-200"><ArtistLinks artists={artists} fallback="Nieznany artysta" /></div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-300">
              <ParticipantBadge userId={entry.user_id} country={entry.country} countryId={entry.country_id} displayName={entry.displayName} />
              {edition && <EditionLink editionId={edition.id} className="font-bold text-white">{editionName(edition.edition_number)}</EditionLink>}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${inContest ? outcome.className : 'bg-white/10 text-slate-300'}`}>
              {inContest ? outcome.label : SONG_ROLE_LABELS[song.song_role]}
            </span>
            {song.youtube_url && (
              <a href={youtubeAtTimestamp(song.youtube_url, song.recap_timestamp_sec)} target="_blank" rel="noreferrer" className={buttonClass.ghost}>
                <ExternalLink className="h-3.5 w-3.5" /> YouTube
              </a>
            )}
          </div>
        </div>
        {(entry.is_dsq || entry.is_dnf) && entry.dsq_reason && (
          <Notice tone={entry.is_dsq ? 'danger' : 'info'} className="mt-4">{entry.is_dsq ? 'DSQ' : 'DNF'}: {entry.dsq_reason}</Notice>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-5">
          {videoId && (
            <div className="aspect-video overflow-hidden rounded-2xl border border-white/10 bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${videoId}${song.recap_timestamp_sec ? `?start=${song.recap_timestamp_sec}` : ''}`}
                title={song.title}
                allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          )}
          {stages.map(({ standings, row, published }) => <StageCard key={standings.heat.id} standings={standings} row={row} published={published} />)}
          {inContest && !stages.length && (
            <Card><p className="text-sm text-slate-400">Wyniki tej piosenki nie zostały jeszcze opublikowane.</p></Card>
          )}
        </div>

        <Card className="h-fit space-y-3">
          <h2 className="font-bold text-white">Szczegóły</h2>
          <dl className="space-y-2 text-sm">
            <Detail label="Rola w zgłoszeniu">{inContest ? 'Piosenka konkursowa' : SONG_ROLE_LABELS[song.song_role]}</Detail>
            <Detail label="Wybór piosenki">{SELECTION_LABELS[entry.selection_type]}</Detail>
            {entry.running_order != null && <Detail label="Kolejność występu">#{entry.running_order}</Detail>}
            {entry.is_host_entry && <Detail label="Host">Piosenka hosta — bezpośrednio w finale</Detail>}
          </dl>
          {otherSongs.length > 0 && (
            <div className="border-t border-white/10 pt-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Inne piosenki w tym zgłoszeniu</h3>
              <ul className="mt-2 space-y-1.5 text-sm">
                {otherSongs.map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-2">
                    <SongCredit songId={item.id} title={item.title} artists={entryArtistRefs(entry, item)} className="min-w-0 truncate text-slate-200" />
                    <span className="shrink-0 text-[11px] text-slate-500">{item.is_approved_for_edition ? 'konkursowa' : SONG_ROLE_LABELS[item.song_role]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 rounded-lg bg-white/5 px-3 py-2">
      <dt className="text-slate-400">{label}</dt>
      <dd className="text-right font-semibold text-white">{children}</dd>
    </div>
  );
}

function StageCard({ standings, row, published }: { standings: HeatStandings; row: StandingRow; published: boolean }) {
  const { heat, columns } = standings;
  const received = columns
    .filter((column) => column.bucket !== 'tele' && (row.cells.get(column.key) ?? 0) > 0)
    .map((column) => ({ column, points: row.cells.get(column.key) ?? 0 }))
    .sort((a, b) => b.points - a.points);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold text-white">{heat.name}{!published && <span className="ml-2 text-xs font-normal text-amber-300">niepubliczne</span>}</h2>
        {!heat.is_final && !row.excluded && (
          <span className={`text-xs font-bold ${row.qualified ? 'text-emerald-300' : 'text-slate-400'}`}>{row.qualified ? 'Awans do finału' : 'Bez awansu'}</span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Miejsce" value={row.excluded ? (row.isDsq ? 'DSQ' : 'DNF') : `${row.rank}.`} />
        <Stat label="Punkty" value={row.total} />
        <Stat label="Jury" value={row.jury + row.rotw} />
        {heat.is_final ? <Stat label="Televote" value={row.tele} /> : <Stat label="Krajów w heacie" value={standings.rows.length} />}
      </div>
      {received.length > 0 && (
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Punkty od</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {received.map(({ column, points }) => (
              <span key={column.key} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-slate-200" title={column.country?.name ?? column.label}>
                {column.country ? <Flag country={column.country} className="h-3 w-4" /> : <span className="font-bold text-violet-300">{column.label}</span>}
                <span className={`font-bold ${points >= 10 ? 'text-amber-200' : 'text-white'}`}>{points}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className="text-xl font-extrabold text-white">{value}</div>
    </div>
  );
}
