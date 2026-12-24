import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { buildEntryViews, chunk, loadArtistRefsForSongs, loadCountries, loadEditionsMap, loadProfileNames } from '../lib/data';
import { loadArtistAppearances, mainStartsByArtist, MAX_MAIN_STARTS } from '../lib/artists';
import { errorMessage } from '../lib/format';
import { Flag, Loading, Notice } from '../components/ui';
import { EditInDatabaseLink } from '../components/links';
import { ArtistSongCard } from '../components/ArtistSongs';
import { groupSongs, type SongAppearance } from '../lib/artistSongs';
import { ArtistAvatar } from '../components/ArtistAvatar';
import { useReportSource } from '../hooks/useReportSource';
import { loadWinnersForEntries } from '../lib/results';
import type { artist_aliases, artists, countries } from '../types/database';

type PageData = {
  artist: artists;
  country: countries | null;
  aliases: artist_aliases[];
  appearances: SongAppearance[];
  starts: number;
};

export function ArtistPage() {
  const { id } = useParams();
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
    try {
      const artistId = Number(id);
      const { data: artist } = Number.isInteger(artistId)
        ? await supabase.from('artists').select('*').eq('id', artistId).maybeSingle()
        : { data: null };
      if (!artist) throw new Error('Nie znaleziono artysty.');
      const [{ data: aliasRows }, appearances] = await Promise.all([
        supabase.from('artist_aliases').select('*').eq('artist_id', artist.id).order('alias_name'),
        loadArtistAppearances([artist.id]),
      ]);
      const entryIds = Array.from(new Set(appearances.flatMap((item) => (item.entry ? [item.entry.id] : []))));
      const entryRows = (await Promise.all(chunk(entryIds).map(async (ids) => (await supabase.from('entries').select('*').in('id', ids)).data ?? []))).flat();
      const presList = appearances.flatMap((item) => item.preselections);
      const [views, countryMap, songArtists, owners] = await Promise.all([
        buildEntryViews(entryRows),
        loadCountries([...(artist.country_id != null ? [artist.country_id] : []), ...presList.map((pres) => pres.countryId)]),
        loadArtistRefsForSongs(appearances.map((item) => item.song.id)),
        loadProfileNames(presList.map((pres) => pres.userId)),
      ]);
      const viewMap = new Map(views.map((view) => [view.id, view]));
      const editionMap = await loadEditionsMap([...entryRows.map((row) => row.edition_id), ...presList.map((pres) => pres.editionId)]);
      setData({
        artist,
        country: artist.country_id != null ? countryMap.get(artist.country_id) ?? null : null,
        aliases: aliasRows ?? [],
        starts: mainStartsByArtist(appearances).get(artist.id)?.size ?? 0,
        appearances: appearances
          .map((item) => ({
            ...item,
            view: item.entry ? viewMap.get(item.entry.id) ?? null : null,
            edition: item.editionId != null ? editionMap.get(item.editionId) ?? null : null,
            artists: songArtists.get(item.song.id) ?? [],
            preselections: item.preselections.map((pres) => ({
              ...pres,
              edition: editionMap.get(pres.editionId) ?? null,
              country: countryMap.get(pres.countryId) ?? null,
              owner: pres.userId ? owners.get(pres.userId)?.display_name ?? null : null,
            })),
          })),
      });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id]);

  useLoad(load);

  // Zwycięzców liczymy w tle (wyniki finałów), żeby nie opóźniać wczytania strony.
  const [winners, setWinners] = useState<{ data: PageData; ids: Set<number> } | null>(null);
  useEffect(() => {
    if (!data) return;
    let active = true;
    const views = data.appearances.flatMap((item) => (item.view ? [item.view] : []));
    const editionMap = new Map(data.appearances.flatMap((item) => (item.edition ? [[item.edition.id, item.edition] as const] : [])));
    void loadWinnersForEntries(views, editionMap).then((ids) => { if (active) setWinners({ data, ids }); });
    return () => { active = false; };
  }, [data]);
  const winnerIds = winners?.data === data ? winners.ids : null;

  useReportSource(data ? `Strona artysty: ${data.artist.canonical_name}` : null);

  if (error) return <Notice tone="warning">{error} <Link to="/database" className="underline">Archiwum</Link></Notice>;
  if (!data) return <Loading label="Wczytywanie artysty..." />;

  const { artist, country, aliases, appearances, starts } = data;
  const songs = groupSongs(appearances);
  const limitReached = starts >= MAX_MAIN_STARTS;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wstecz</button>
        <EditInDatabaseLink kind="artist" id={artist.id} />
      </div>
      <section className="adsc-card adsc-glow-border relative isolate overflow-clip rounded-2xl">
        {/* Rozmyta kopia zdjęcia jako poświata — barwi całą sekcję kolorami zdjęcia. */}
        {artist.image_url && (
          <img src={artist.image_url} alt="" aria-hidden referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-15 blur-3xl" />
        )}
        <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {/* Lewa kolumna: zdjęcie 3:4 wtapiające się w tło (w dół na telefonie, w prawo od lg), na nim dane artysty. */}
          <div className="relative self-start lg:sticky lg:top-20">
            <div className="relative [mask-image:linear-gradient(to_bottom,black_70%,transparent)] lg:[mask-image:linear-gradient(to_right,black_65%,transparent)]">
              <ArtistAvatar url={artist.image_url} name={artist.canonical_name} rounded="rounded-none" className="aspect-[3/4] w-full !border-0" />
              {/* Przyciemnienie pod tekstem — wewnątrz maski, więc zanika w prawo razem ze zdjęciem. */}
              <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-[#0b1024] via-[#0b1024]/75 to-transparent" />
            </div>
            <div className="absolute inset-x-0 bottom-0 p-6 lg:pr-[30%]">
              <h1 className="text-3xl font-extrabold leading-tight text-white drop-shadow-lg sm:text-4xl">{artist.canonical_name}</h1>
              <p className="mt-2 flex items-center gap-2 text-sm text-slate-200">
                {country && <Flag country={country} className="h-4 w-6" />}
                {country ? country.name : 'Narodowość nieznana'}
              </p>
              {aliases.length > 0 && <p className="mt-1 text-sm text-slate-300">AKA: {aliases.map((alias) => alias.alias_name).join(', ')}</p>}
              <div className="mt-4 flex flex-wrap items-stretch gap-2">
                <div className={`rounded-xl border px-4 py-2 text-center backdrop-blur ${limitReached ? 'border-rose-500/35 bg-rose-500/15' : 'border-emerald-400/30 bg-emerald-500/15'}`}>
                  <div className={`text-2xl font-extrabold ${limitReached ? 'text-rose-200' : 'text-emerald-200'}`}>{starts}/{MAX_MAIN_STARTS}</div>
                  <div className="text-[11px] text-slate-300">{limitReached ? 'limit startów wyczerpany' : 'starty w edycjach'}</div>
                </div>
                {artist.is_esc_artist && (
                  <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-4 py-2 text-center backdrop-blur" title="Artysta wystąpił na Eurowizji — nie może już startować w ADSC">
                    <div className="text-2xl font-extrabold text-amber-200">ESC</div>
                    <div className="text-[11px] text-slate-300">wystąpił(a) na Eurowizji</div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Prawa kolumna: piosenki. */}
          <div className="min-w-0 p-5 sm:p-6">
            <h2 className="font-bold text-white">Piosenki ({songs.length})</h2>
            <div className="mt-3 space-y-2">
              {songs.map((group) => <ArtistSongCard key={group.song.id} group={group} winnerIds={winnerIds} />)}
              {!songs.length && <p className="text-sm text-slate-400">Brak zapisanych piosenek.</p>}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

