import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Crown, Settings2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { buildEntryViews, loadEditionsMap, type EntryView } from '../lib/data';
import { loadWinnersForEntries } from '../lib/results';
import { editionName, errorMessage, roleLabel } from '../lib/format';
import { buttonClass } from '../lib/styles';
import { Card, Flag, Loading, Notice } from '../components/ui';
import { EntryHistory } from '../components/EntryHistory';
import { EditionLink, ParticipantLink } from '../components/links';
import { useReportSource } from '../hooks/useReportSource';
import type { countries, editions, profiles } from '../types/database';

type PageData = {
  profile: profiles | null;
  country: countries | null;
  entries: EntryView[];
  editionMap: Map<number, editions>;
  hosted: editions[];
};

/** Strona uczestnika (/users/:id) albo kraju (/countries/:id) z historią startów. */
export function ParticipantPage({ mode }: { mode: 'user' | 'country' }) {
  const { id } = useParams();
  const { profile: me } = useAuthAndProfile();
  const [data, setData] = useState<PageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [winners, setWinners] = useState<{ data: PageData; ids: Set<number> } | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
    try {
      let profile: profiles | null = null;
      let country: countries | null = null;
      if (mode === 'user') {
        const { data: profileRow, error: profileError } = await supabase.from('profiles').select('*').eq('id', id ?? '').maybeSingle();
        if (profileError) throw profileError;
        profile = profileRow;
        if (profile?.country_id) {
          country = (await supabase.from('countries').select('*').eq('id', profile.country_id).maybeSingle()).data;
        }
      } else {
        const countryId = Number(id);
        if (!Number.isInteger(countryId)) throw new Error('Nieprawidłowy kraj.');
        country = (await supabase.from('countries').select('*').eq('id', countryId).maybeSingle()).data;
        profile = (await supabase.from('profiles').select('*').eq('country_id', countryId).maybeSingle()).data;
      }
      if (!profile && !country) throw new Error(mode === 'user' ? 'Nie znaleziono uczestnika.' : 'Nie znaleziono kraju.');

      // Strona kraju pokazuje wszystkie starty tego kraju, strona użytkownika — jego starty.
      const entryQuery = mode === 'user'
        ? supabase.from('entries').select('*').eq('user_id', profile?.id ?? '')
        : supabase.from('entries').select('*').eq('country_id', country?.id ?? 0);
      const [{ data: entryRows, error: entriesError }, { data: hostedRows }] = await Promise.all([
        entryQuery,
        profile ? supabase.from('editions').select('*').eq('host_user_id', profile.id).order('edition_number') : Promise.resolve({ data: [] as editions[] }),
      ]);
      if (entriesError) throw entriesError;
      const entries = await buildEntryViews(entryRows ?? []);
      const editionMap = await loadEditionsMap(entries.map((entry) => entry.edition_id));
      setData({ profile, country, entries, editionMap, hosted: hostedRows ?? [] });
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id, mode]);

  useLoad(load);

  // Zwycięzców liczymy w tle (wyniki finałów) — tylko dla startów zakończonych finałem.
  useEffect(() => {
    if (!data) return;
    let active = true;
    void loadWinnersForEntries(data.entries, data.editionMap).then((ids) => { if (active) setWinners({ data, ids }); });
    return () => { active = false; };
  }, [data]);

  useReportSource(!data ? null : mode === 'user'
    ? `Profil użytkownika: ${data.profile?.display_name || 'uczestnik'}`
    : `Strona kraju: ${data.country?.name ?? '?'}`);

  if (error) return <Notice tone="warning">{error} <Link to="/" className="underline">Strona główna</Link></Notice>;
  if (!data) return <Loading label="Wczytywanie..." />;

  const { profile, country, entries, editionMap, hosted } = data;
  const contest = entries.filter((entry) => entry.status === 'accepted');
  const finals = contest.filter((entry) => entry.qualified_to_final || entry.is_host_entry).length;
  const decided = contest.filter((entry) => entry.qualified_to_final != null || entry.is_host_entry).length;
  const dsq = entries.filter((entry) => entry.is_dsq).length;
  const otherUsers = mode === 'country'
    ? Array.from(new Map(entries.filter((entry) => entry.user_id && entry.user_id !== profile?.id).map((entry) => [entry.user_id, entry.displayName])))
    : [];

  const stats = [
    ['Starty', contest.length],
    ['Finały', decided
      ? <>{finals}/{decided} <span className="text-sm font-semibold text-cyan-300">({Math.round((finals / decided) * 100)}%)</span></>
      : finals],
    ['Hostowane edycje', hosted.length],
    ['DSQ', dsq],
  ] as const;

  return (
    <div className="space-y-5">
      <button type="button" onClick={() => window.history.back()} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="h-3.5 w-3.5" /> Wstecz</button>
      <section className="adsc-card adsc-glow-border rounded-2xl p-6">
        <div className="flex flex-wrap items-center gap-4">
          <Flag country={country} className="h-16 w-24" />
          <div className="min-w-0 flex-1">
            {mode === 'user' ? (
              <>
                <h1 className="truncate text-2xl font-extrabold text-white">{profile?.display_name || 'Uczestnik'}</h1>
                <div className="mt-0.5 text-sm text-slate-300">
                  {country ? <Link to={`/countries/${country.id}`} className="hover:text-cyan-200 hover:underline">{country.name}</Link> : 'Brak przypisanego kraju'}
                  {profile?.role && <span className="text-slate-500"> • {roleLabel(profile.role)}</span>}
                </div>
              </>
            ) : (
              <>
                <h1 className="truncate text-2xl font-extrabold text-white">{country?.name}</h1>
                <div className="mt-0.5 text-sm text-slate-300">
                  {profile ? <>Uczestnik: <ParticipantLink userId={profile.id} countryId={country?.id} className="font-bold text-white">{profile.display_name}</ParticipantLink></> : 'Kraj bez przypisanego uczestnika'}
                </div>
                {otherUsers.length > 0 && (
                  <div className="mt-0.5 text-xs text-slate-400">
                    Wcześniej: {otherUsers.map(([userId, name], index) => (
                      <span key={userId}>{index > 0 && ', '}<ParticipantLink userId={userId} countryId={null}>{name ?? 'uczestnik'}</ParticipantLink></span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          {profile && can.manageUsers(me?.role) && (
            <Link to={`/management/users/${profile.id}`} className={buttonClass.accent}><Settings2 className="h-4 w-4" /> Zarządzaj</Link>
          )}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stats.map(([label, value]) => (
            <div key={label} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="text-xl font-extrabold text-white">{value}</dd>
            </div>
          ))}
        </dl>
        {hosted.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <Crown className="h-4 w-4 text-amber-300" /> Host:
            {hosted.map((edition) => (
              <EditionLink key={edition.id} editionId={edition.id} className="rounded-lg border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 font-bold text-amber-100">
                {editionName(edition.edition_number)}
              </EditionLink>
            ))}
          </div>
        )}
      </section>

      <Card>
        <h2 className="font-bold text-white">Historia startów</h2>
        <div className="mt-3">
          <EntryHistory entries={entries} editionMap={editionMap} winnerEntryIds={winners?.data === data ? winners.ids : undefined} showParticipant={mode === 'country' && otherUsers.length > 0} />
        </div>
      </Card>
    </div>
  );
}
