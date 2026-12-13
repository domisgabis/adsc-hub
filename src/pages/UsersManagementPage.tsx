import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, UserPlus, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import type { countries, entries, entry_songs, invites, profiles, UserRole } from '../types/database';

type ProfileRow = profiles & { country?: countries | null };

export function UsersManagementPage() {
  const { profile } = useAuthAndProfile();
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [invites, setInvites] = useState<invites[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.role !== 'admin') return;
    void (async () => {
      const [profileResult, countryResult, inviteResult] = await Promise.all([
        supabase.from('profiles').select('*').order('display_name'),
        supabase.from('countries').select('*').order('name'),
        supabase.from('invites').select('*').order('created_at', { ascending: false }),
      ]);
      if (profileResult.error) setMessage(profileResult.error.message);
      if (countryResult.error) setMessage(countryResult.error.message);
      if (inviteResult.error) setMessage(inviteResult.error.message);
      const countryRows = (countryResult.data ?? []) as unknown as countries[];
      setProfiles(((profileResult.data ?? []) as unknown as profiles[]).map((item) => ({
        ...item,
        country: countryRows.find((country) => country.id === item.country_id) ?? null,
      })));
      setInvites((inviteResult.data ?? []) as unknown as invites[]);
    })();
  }, [profile?.role]);

  async function createInvite() {
    setMessage(null);
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = crypto.randomUUID().replace(/-/g, '');
const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

const { data, error } = await supabase
  .from('invites')
  .insert({
    token,
    role: null,
    created_by: profile?.id,
    expires_at: expiresAt,
  })
  .select('id, token, expires_at')
  .single();
    if (error) {
      setMessage(error.message);
      return;
    }
    setInvites((items) => [data as unknown as invites, ...items]);
    const link = `${window.location.origin}${window.location.pathname}#/register?token=${token}`;
    try {
      await navigator.clipboard.writeText(link);
      setMessage('Zaproszenie utworzone i skopiowane do schowka.');
    } catch {
      setMessage(`Zaproszenie utworzone: ${link}`);
    }
  }

  if (profile?.role !== 'admin') {
    return <div className="adsc-card rounded-2xl p-8 text-center text-sm text-slate-300">Brak dostępu.</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><Users className="h-6 w-6 text-cyan-400" /> Użytkownicy</h1>
        <button type="button" onClick={() => void createInvite()}
          className="inline-flex items-center gap-2 rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-4 py-2.5 text-sm font-bold text-fuchsia-100">
          <UserPlus className="h-4 w-4" /> Zaproś nowego uczestnika
        </button>
      </div>

      <section className="adsc-card overflow-hidden rounded-2xl">
        <div className="border-b border-white/10 px-4 py-3 font-bold text-white">Zaproszenia</div>
        <div className="divide-y divide-white/5">
          {invites.map((invite) => {
            const link = `${window.location.origin}${window.location.pathname}#/register?token=${invite.token}`;
            const active = !invite.used_at && (!invite.expires_at || new Date(invite.expires_at).getTime() > Date.now());
            return (
              <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className={`text-xs font-bold ${active ? 'text-emerald-300' : 'text-slate-400'}`}>{active ? 'Aktywne' : invite.used_at ? 'Wykorzystane' : 'Wygasłe'}</div>
                  <div className="mt-1 max-w-[620px] truncate text-xs text-slate-400">{link}</div>
                </div>
                <button type="button" onClick={() => void navigator.clipboard.writeText(link)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1.5 text-xs text-slate-200">
                  <Copy className="h-3.5 w-3.5" /> Kopiuj
                </button>
              </div>
            );
          })}
          {!invites.length && <p className="px-4 py-5 text-sm text-slate-400">Brak zaproszeń.</p>}
        </div>
      </section>

      <section className="adsc-card overflow-x-auto rounded-2xl">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-white/10 text-xs uppercase text-slate-400">
            <tr><th className="px-4 py-3">Nick</th><th className="px-4 py-3">Kraj</th><th className="px-4 py-3">Rola</th><th className="px-4 py-3">Ban</th></tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {profiles.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3"><Link to={`/management/users/${item.id}`} className="font-bold text-cyan-200 hover:text-cyan-100">{item.display_name || item.id}</Link></td>
                <td className="px-4 py-3">{item.country?.flag_url && <img src={item.country.flag_url} alt="" className="mr-2 inline h-4 w-6 rounded object-cover" />}{item.country?.name ?? 'Brak'}</td>
                <td className="px-4 py-3 text-slate-300">{item.role ?? 'Uczestnik'}</td>
                <td className="px-4 py-3 text-slate-300">{item.banned_until_edition_number ? `Do #${item.banned_until_edition_number}` : 'Brak'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {message && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{message}</div>}
    </div>
  );
}

export function UserDetailPage() {
  const { userId } = useParams();
  const { profile } = useAuthAndProfile();
  const [userProfile, setUserProfile] = useState<profiles | null>(null);
  const [country, setCountry] = useState<countries | null>(null);
  const [countries, setCountries] = useState<countries[]>([]);
  const [entries, setEntries] = useState<Array<entries & { songs: entry_songs[] }>>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.role !== 'admin' || !userId) return;
    void (async () => {
      const [{ data: profileData }, { data: countryData }, { data: entryData }, { data: countryRows }] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabase.from('profiles').select('country_id').eq('id', userId).maybeSingle(),
        supabase.from('entries').select('*').eq('user_id', userId),
        supabase.from('countries').select('*').order('name'),
      ]);
      setUserProfile((profileData as unknown as profiles) ?? null);
      setCountries((countryRows ?? []) as unknown as countries[]);
      const fixedCountryId = (countryData as unknown as { country_id: string | null } | null)?.country_id;
      setCountry(((countryRows ?? []) as unknown as countries[]).find((item) => item.id === fixedCountryId) ?? null);
      const entryRows = (entryData ?? []) as unknown as entries[];
      if (entryRows.length) {
        const ids = entryRows.map((entry) => entry.id);
        const { data: songRows } = await supabase.from('entry_songs').select('*').in('entry_id', ids);
        setEntries(entryRows.map((entry) => ({
          ...entry,
          songs: ((songRows ?? []) as unknown as entry_songs[]).filter((song) => song.entry_id === entry.id),
        })));
      } else setEntries([]);
    })();
  }, [profile?.role, userId]);

  async function update(patch: Partial<profiles>) {
    if (!userProfile) return;
    setMessage(null);
    const { error } = await supabase.from('profiles').update(patch).eq('id', userProfile.id);
    if (error) setMessage(error.message);
    else {
      setUserProfile({ ...userProfile, ...patch });
      if (patch.country_id !== undefined) setCountry(countries.find((item) => item.id === patch.country_id) ?? null);
      setMessage('Profil zaktualizowany.');
    }
  }

  if (profile?.role !== 'admin') return <div className="adsc-card rounded-2xl p-8 text-center text-sm text-slate-300">Brak dostępu.</div>;
  if (!userProfile) return <div className="adsc-card rounded-2xl p-6 text-sm text-slate-400">Wczytywanie użytkownika...</div>;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold text-white">{userProfile.display_name || 'Użytkownik'}</h1>
      <section className="adsc-card grid gap-4 rounded-2xl p-5 md:grid-cols-2">
        <label className="text-xs text-slate-400">Nick
          <input value={userProfile.display_name ?? ''} onChange={(event) => setUserProfile({ ...userProfile, display_name: event.target.value })}
            onBlur={() => void update({ display_name: userProfile.display_name })}
            className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
        </label>
        <label className="text-xs text-slate-400">Kraj
          <select value={userProfile.country_id ?? ''} onChange={(event) => void update({ country_id: event.target.value || null })}
            className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white">
            <option value="">Brak kraju</option>
            {countries.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">Rola systemowa
          <select value={userProfile.role ?? ''} onChange={(event) => void update({ role: (event.target.value as UserRole) || null })}
            className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white">
            <option value="">Uczestnik</option><option value="moderator">moderator</option><option value="technician">technician</option><option value="deputy_admin">deputy_admin</option><option value="admin">admin</option>
          </select>
        </label>
        <label className="text-xs text-slate-400">Ban do edycji
          <input type="number" value={userProfile.banned_until_edition_number ?? ''} onChange={(event) => setUserProfile({ ...userProfile, banned_until_edition_number: event.target.value ? Number(event.target.value) : null })}
            onBlur={() => void update({ banned_until_edition_number: userProfile.banned_until_edition_number })}
            className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
        </label>
        <label className="text-xs text-slate-400 md:col-span-2">Powód bana
          <input value={userProfile.ban_reason ?? ''} onChange={(event) => setUserProfile({ ...userProfile, ban_reason: event.target.value })}
            onBlur={() => void update({ ban_reason: userProfile.ban_reason })}
            className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white" />
        </label>
      </section>
      {country && <div className="text-sm text-slate-300">{country.flag_url && <img src={country.flag_url} alt="" className="mr-2 inline h-5 w-8 rounded object-cover" />}{country.name}</div>}
      <section className="adsc-card rounded-2xl p-5">
        <h2 className="font-bold text-white">Zgłoszenia i historia</h2>
        <div className="mt-3 space-y-2">
          {entries.map((entry) => (
            <div key={entry.id} className="rounded-xl border border-white/10 bg-white/5 p-3">
              <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="text-white">Edycja {entry.edition_id}</span><span className={entry.is_dsq ? 'text-rose-300' : 'text-slate-300'}>{entry.is_dsq ? 'DSQ' : entry.status}</span></div>
              {entry.songs.map((song) => <div key={song.id} className="mt-1 text-xs text-slate-400">{song.title}</div>)}
            </div>
          ))}
          {!entries.length && <p className="text-sm text-slate-400">Brak zgłoszeń.</p>}
        </div>
      </section>
      {message && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{message}</div>}
    </div>
  );
}
