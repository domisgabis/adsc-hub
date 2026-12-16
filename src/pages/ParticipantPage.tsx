import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft, Settings2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { buildEntryViews, entryArtists, fetchEditionEntries, loadEditionsMap, type EntryView } from '../lib/data';
import { loadWinnersForEntries } from '../lib/results';
import { editionName, errorMessage, roleLabel } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, Loading, Notice } from '../components/ui';
import { EntryHistory } from '../components/EntryHistory';
import { AchievementShowcase } from '../components/AchievementShowcase';
import { EditionLink, SongLink } from '../components/links';
import { useReportSource } from '../hooks/useReportSource';
import type { countries, editions, profiles } from '../types/database';

type TopPick = { position: number; songId: number; entry: EntryView | null };
type RankingTop3 = { editionId: number; editionNumber: number; picks: TopPick[] };

/** Top 3 z rankingu edycji bez własnego kraju (tylko zakończone edycje — reszta rankingu zostaje prywatna). */
async function loadRankingTop3(userId: string): Promise<RankingTop3 | null> {
  const { data: rows } = await supabase.rpc('get_ranking_top3', { p_user_id: userId });
  if (!rows?.length) return null;
  const { edition_id: editionId, edition_number: editionNumber } = rows[0];
  const entries = await fetchEditionEntries(editionId);
  const bySong = new Map(entries.flatMap((entry) => entry.songs.map((song) => [song.id, entry] as const)));
  return { editionId, editionNumber, picks: rows.map((row) => ({ position: row.position, songId: row.song_id, entry: bySong.get(row.song_id) ?? null })) };
}

type PageData = {
  profile: profiles | null;
  country: countries | null;
  entries: EntryView[];
  editionMap: Map<number, editions>;
  top3: RankingTop3 | null;
};

/**
 * /users/:id — jeden kraj = jeden uczestnik, więc profil użytkownika to po prostu
 * strona jego kraju. Przekierowanie zachowuje stare linki.
 */
export function UserRedirectPage() {
  const { id } = useParams();
  const [target, setTarget] = useState<{ id: string | undefined; path: string | null } | null>(null);
  useEffect(() => {
    let active = true;
    void supabase.from('profiles').select('country_id').eq('id', id ?? '').maybeSingle().then(({ data }) => {
      if (active) setTarget({ id, path: data?.country_id != null ? `/countries/${data.country_id}` : null });
    });
    return () => { active = false; };
  }, [id]);
  if (!target || target.id !== id) return <Loading label="Wczytywanie..." />;
  if (!target.path) return <Notice tone="warning">Ten użytkownik nie ma przypisanego kraju. <Link to="/" className="underline">Strona główna</Link></Notice>;
  return <Navigate to={target.path} replace />;
}

/** Strona uczestnika = strona kraju (/countries/:id): nagłówek, gablota, historia startów. */
export function ParticipantPage() {
  const { id } = useParams();
  const { profile: me } = useAuthAndProfile();
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [winners, setWinners] = useState<{ data: PageData; ids: Set<number> } | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
    try {
      const countryId = Number(id);
      if (!Number.isInteger(countryId)) throw new Error('Nieprawidłowy kraj.');
      const [{ data: country }, { data: profile }] = await Promise.all([
        supabase.from('countries').select('*').eq('id', countryId).maybeSingle(),
        supabase.from('profiles').select('*').eq('country_id', countryId).maybeSingle(),
      ]);
      if (!country) throw new Error('Nie znaleziono kraju.');

      const { data: entryRows, error: entriesError } = await supabase.from('entries').select('*').eq('country_id', countryId);
      if (entriesError) throw entriesError;
      const entries = await buildEntryViews(entryRows ?? []);
      const [editionMap, top3] = await Promise.all([
        loadEditionsMap(entries.map((entry) => entry.edition_id)),
        profile ? loadRankingTop3(profile.id).catch(() => null) : Promise.resolve(null),
      ]);
      setData({ profile: profile ?? null, country, entries, editionMap, top3 });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id]);

  useLoad(load);

  // Zwycięzców liczymy w tle (wyniki finałów) — tylko dla startów zakończonych finałem.
  useEffect(() => {
    if (!data) return;
    let active = true;
    void loadWinnersForEntries(data.entries, data.editionMap).then((ids) => { if (active) setWinners({ data, ids }); });
    return () => { active = false; };
  }, [data]);

  useReportSource(!data ? null : `Strona uczestnika: ${data.country?.name ?? '?'}${data.profile ? ` (${data.profile.display_name})` : ''}`);

  if (error) return <Notice tone="warning">{error} <Link to="/" className="underline">Strona główna</Link></Notice>;
  if (!data) return <Loading label="Wczytywanie..." />;

  const { profile, country, entries, editionMap, top3 } = data;
  const contest = entries.filter((entry) => entry.status === 'accepted');
  const finals = contest.filter((entry) => entry.qualified_to_final || entry.is_host_entry).length;
  const decided = contest.filter((entry) => entry.qualified_to_final != null || entry.is_host_entry).length;
  // Starty zgłoszone wcześniej z innego konta (dziś nie występuje — jeden kraj = jeden uczestnik).
  const otherUsers = Array.from(new Map(entries.filter((entry) => entry.user_id && entry.user_id !== profile?.id).map((entry) => [entry.user_id, entry.displayName])));

  const stats = [
    ['Starty', contest.length],
    ['Finały', decided
      ? <>{finals}/{decided} <span className="text-sm font-semibold text-cyan-300">({Math.round((finals / decided) * 100)}%)</span></>
      : finals],
  ] as const;

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wstecz</button>
      <section className="adsc-card adsc-glow-border rounded-2xl p-6">
        <div className="flex flex-wrap items-center gap-4">
          <Flag country={country} className="h-16 w-24" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-extrabold text-white">{country?.name}</h1>
            <div className="mt-0.5 text-sm text-slate-300">
              {profile
                ? <><span className="font-bold text-white">{profile.display_name}</span>{profile.role && <span className="text-slate-500"> • {roleLabel(profile.role)}</span>}</>
                : 'Kraj bez przypisanego uczestnika'}
            </div>
            {otherUsers.length > 0 && (
              <div className="mt-0.5 text-xs text-slate-400">
                Wcześniej: {otherUsers.map(([userId, name], index) => (
                  <span key={userId}>{index > 0 && ', '}{name ?? 'uczestnik'}</span>
                ))}
              </div>
            )}
          </div>
          {profile && can.manageUsers(me?.role) && (
            <Link to={`/management/users/${profile.id}`} className={buttonClass.accent}><Settings2 className="h-4 w-4" /> Zarządzaj</Link>
          )}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-2">
          {stats.map(([label, value]) => (
            <div key={label} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="text-xl font-extrabold text-white">{value}</dd>
            </div>
          ))}
        </dl>
        {top3 && (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-xs text-slate-400">
              Top 3 z rankingu — <EditionLink editionId={top3.editionId} className="font-semibold text-slate-300">{editionName(top3.editionNumber)}</EditionLink>
            </div>
            <ol className="mt-2 space-y-1.5">
              {top3.picks.map(({ position, songId, entry }) => {
                const song = entry?.songs.find((item) => item.id === songId) ?? null;
                const artists = entry ? entryArtists(entry, song) : '';
                return (
                  <li key={position} className="flex min-w-0 items-center gap-2 text-sm">
                    <span className="w-5 shrink-0 text-right font-extrabold text-cyan-300">{position}.</span>
                    <Flag country={entry?.country} className="h-4 w-6" />
                    <span className="min-w-0 truncate text-slate-200">
                      {artists && <>{artists} — </>}
                      <SongLink songId={songId} className="font-semibold text-white">{song?.title ?? 'Utwór'}</SongLink>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </section>

      <AchievementShowcase achievements={[]} />

      <Card>
        <h2 className="font-bold text-white">Historia startów</h2>
        <div className="mt-3">
          <EntryHistory entries={entries} editionMap={editionMap} winnerEntryIds={winners?.data === data ? winners.ids : undefined} showParticipant={otherUsers.length > 0} />
        </div>
      </Card>
    </div>
  );
}
