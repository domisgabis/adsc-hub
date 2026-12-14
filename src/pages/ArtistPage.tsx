import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Mic2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { buildEntryViews, chunk, entryArtistRefs, entryOutcome, loadCountries, loadEditionsMap, type EntryView } from '../lib/data';
import { isMainStart, loadArtistAppearances, mainStartsByArtist, MAX_MAIN_STARTS, type ArtistAppearance } from '../lib/artists';
import { editionName, errorMessage, SONG_ROLE_LABELS } from '../lib/format';
import { Card, Flag, Loading, Notice } from '../components/ui';
import { EditionLink, ParticipantBadge, SongCredit } from '../components/links';
import type { artist_aliases, artists, countries, editions } from '../types/database';

type Appearance = ArtistAppearance & { view: EntryView | null; edition: editions | null };

type PageData = {
  artist: artists;
  country: countries | null;
  aliases: artist_aliases[];
  appearances: Appearance[];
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
      const entryIds = Array.from(new Set(appearances.map((item) => item.entry.id)));
      const entryRows = (await Promise.all(chunk(entryIds).map(async (ids) => (await supabase.from('entries').select('*').in('id', ids)).data ?? []))).flat();
      const [views, countryMap] = await Promise.all([
        buildEntryViews(entryRows),
        artist.country_id != null ? loadCountries([artist.country_id]) : Promise.resolve(new Map<number, countries>()),
      ]);
      const viewMap = new Map(views.map((view) => [view.id, view]));
      const editionMap = await loadEditionsMap(views.map((view) => view.edition_id));
      setData({
        artist,
        country: artist.country_id != null ? countryMap.get(artist.country_id) ?? null : null,
        aliases: aliasRows ?? [],
        starts: mainStartsByArtist(appearances).get(artist.id)?.size ?? 0,
        appearances: appearances
          .map((item) => ({ ...item, view: viewMap.get(item.entry.id) ?? null, edition: editionMap.get(item.entry.edition_id) ?? null }))
          .sort((a, b) => (b.edition?.edition_number ?? 0) - (a.edition?.edition_number ?? 0)),
      });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id]);

  useLoad(load);

  if (error) return <Notice tone="warning">{error} <Link to="/database" className="underline">Archiwum</Link></Notice>;
  if (!data) return <Loading label="Wczytywanie artysty..." />;

  const { artist, country, aliases, appearances, starts } = data;
  const limitReached = starts >= MAX_MAIN_STARTS;

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wstecz</button>
      <section className="adsc-card adsc-glow-border rounded-2xl p-6">
        <div className="flex flex-wrap items-center gap-4">
          {country
            ? <Flag country={country} className="h-12 w-[72px] shadow-lg" />
            : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/30 to-cyan-500/30"><Mic2 className="h-7 w-7 text-white" /></div>}
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-extrabold text-white">{artist.canonical_name}</h1>
            <p className="text-sm text-slate-300">{country ? country.name : 'Narodowość nieznana'}</p>
            {aliases.length > 0 && <p className="mt-0.5 text-sm text-slate-400">AKA: {aliases.map((alias) => alias.alias_name).join(', ')}</p>}
          </div>
          <div className={`rounded-xl border px-4 py-2 text-center ${limitReached ? 'border-rose-500/35 bg-rose-500/10' : 'border-emerald-400/30 bg-emerald-500/10'}`}>
            <div className={`text-2xl font-extrabold ${limitReached ? 'text-rose-200' : 'text-emerald-200'}`}>{starts}/{MAX_MAIN_STARTS}</div>
            <div className="text-[11px] text-slate-300">{limitReached ? 'limit startów wyczerpany' : 'starty w edycjach'}</div>
          </div>
        </div>
      </section>

      <Card>
        <h2 className="font-bold text-white">Piosenki ({appearances.length})</h2>
        <div className="mt-3 space-y-2">
          {appearances.map((item) => {
            const main = isMainStart(item);
            const outcome = item.view ? entryOutcome(item.view) : null;
            return (
              <div key={`${item.song.id}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                {item.edition
                  ? <EditionLink editionId={item.edition.id} className="w-20 shrink-0 text-sm font-bold text-white">{editionName(item.edition.edition_number)}</EditionLink>
                  : <span className="w-20 shrink-0 text-sm text-slate-500">—</span>}
                <div className="min-w-0 flex-1">
                  <SongCredit songId={item.song.id} title={item.song.title} artists={item.view ? entryArtistRefs(item.view, item.song) : []} className="block truncate text-sm text-slate-100" />
                  {item.view && (
                    <div className="text-[11px] text-slate-400">
                      <ParticipantBadge userId={item.view.user_id} country={item.view.country} countryId={item.view.country_id} displayName={item.view.displayName} flagClass="h-3 w-4" />
                    </div>
                  )}
                </div>
                {main
                  ? outcome && <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${outcome.className}`}>{outcome.label}</span>
                  : <span className="shrink-0 rounded-full bg-white/10 px-2 py-1 text-[10px] text-slate-400" title="Nie liczy się do limitu startów">{SONG_ROLE_LABELS[item.song.song_role]}</span>}
              </div>
            );
          })}
          {!appearances.length && <p className="text-sm text-slate-400">Brak zapisanych piosenek.</p>}
        </div>
      </Card>
    </div>
  );
}
