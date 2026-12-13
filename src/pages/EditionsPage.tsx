import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, Crown, ShieldAlert } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import type { editions, entries, entry_songs, heat_point_rules, heats, vote_items, votes } from '../types/database';

type EditionRow = editions & { host?: { country?: { flag_url: string | null } | null } | null };

export function EditionsPage() {
  const { profile } = useAuthAndProfile();
  const [items, setItems] = useState<EditionRow[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [profiles, setProfiles] = useState<Array<{ id: string; display_name: string | null }>>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    edition_number: '',
    title: '',
    host_user_id: '',
    host_overridden: false,
    heats_count: 4,
    qualifiers_rule: 'ceil_half' as 'ceil_half' | 'floor_half' | 'custom',
    status: 'draft' as editions['status'],
  });

  useEffect(() => {
    void supabase
      .from('editions')
      .select('*')
      .order('edition_number', { ascending: false })
      .then(async ({ data }) => {
        const editionsData = (data ?? []) as unknown as EditionRow[];
        const hostIds = editionsData.map((edition) => edition.host_user_id).filter(Boolean) as string[];
        if (!hostIds.length) {
          setItems(editionsData);
          return;
        }
        const { data: hostProfiles } = await supabase
          .from('profiles')
          .select('id,country_id')
          .in('id', hostIds);
        const countryIds = ((hostProfiles ?? []) as Array<{ id: string; country_id: string | null }>)
          .map((profile) => profile.country_id).filter(Boolean) as string[];
        const { data: countries } = countryIds.length
          ? await supabase.from('countries').select('id,flag_url').in('id', countryIds)
          : { data: [] };
        const countryMap = new Map(((countries ?? []) as Array<{ id: string; flag_url: string | null }>).map((country) => [country.id, country]));
        const hostMap = new Map(((hostProfiles ?? []) as Array<{ id: string; country_id: string | null }>).map((profile) => [
          profile.id,
          { country: profile.country_id ? countryMap.get(profile.country_id) ?? null : null },
        ]));
        setItems(editionsData.map((edition) => ({ ...edition, host: edition.host_user_id ? hostMap.get(edition.host_user_id) : null })));
      });
    if (profile?.role === 'admin') {
      void supabase.from('profiles').select('id,display_name').order('display_name').then(({ data }) => {
        setProfiles((data ?? []) as Array<{ id: string; display_name: string | null }>);
      });
    }
  }, [profile?.role]);

  useEffect(() => {
    if (!items.length) return;
    setForm((current) => current.edition_number
      ? current
      : {
        ...current,
        edition_number: String(items[0].edition_number + 1),
        host_user_id: items[0].host_user_id ?? '',
        host_overridden: false,
      });
  }, [items]);

  async function createEdition(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    const editionNumber = Number(form.edition_number);
    if (!Number.isInteger(editionNumber) || editionNumber < 1) {
      setSaving(false);
      setMessage('Podaj poprawny numer edycji.');
      return;
    }

    const previousHost = items.length ? items[0].host_user_id : null;
    const hostUserId = form.host_user_id || previousHost;
    const { data: edition, error: editionError } = await supabase
      .from('editions')
      .insert({
        edition_number: editionNumber,
        title: form.title.trim(),
        host_user_id: hostUserId,
        host_overridden: form.host_overridden || Boolean(form.host_user_id),
        heats_count: form.heats_count,
        qualifiers_rule: form.qualifiers_rule,
        status: form.status,
        bookmaker_open: false,
        bookmaker_published: false,
      })
      .select('*')
      .single();
    if (editionError || !edition) {
      setSaving(false);
      setMessage(editionError?.message ?? 'Nie udało się utworzyć edycji.');
      return;
    }

    const heatRows = Array.from({ length: form.heats_count }, (_, index) => ({
      edition_id: edition.id,
      name: `Heat ${index + 1}`,
      heat_number: index + 1,
      is_final: false,
      qualifiers_count: null,
      qualifiers_manual_override: false,
      voting_open: false,
      results_published: false,
    }));
    const { data: heats, error: heatsError } = await supabase
      .from('heats')
      .insert(heatRows)
      .select('id');
    if (heatsError) {
      setSaving(false);
      setMessage(`Edycja utworzona, ale błąd heatów: ${heatsError.message}`);
      return;
    }

    const pointValues = [12, 10, 8, 7, 6, 5, 4, 3, 2, 1];
    const rules = (heats ?? []).flatMap((heat) =>
      pointValues.map((points, index) => ({
        heat_id: heat.id,
        rank_position: index + 1,
        points,
      }))
    );
    if (rules.length) {
      const { error: rulesError } = await supabase.from('heat_point_rules').insert(rules);
      if (rulesError) {
        setSaving(false);
        setMessage(`Edycja i heaty utworzone, ale błąd punktacji: ${rulesError.message}`);
        return;
      }
    }

    setSaving(false);
    setCreateOpen(false);
    setMessage('Nowa edycja oraz heaty zostały utworzone.');
    setItems((items) => [edition as unknown as EditionRow, ...items].sort((a, b) => b.edition_number - a.edition_number));
  }

  return (
    <div className="space-y-4">
      {profile?.role === 'admin' && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setCreateOpen(true)}
            className="rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-4 py-2.5 text-sm font-bold text-fuchsia-100">
            + Dodaj nową edycję
          </button>
        </div>
      )}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <form onSubmit={createEdition} className="adsc-card max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Nowa edycja</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-white/10 px-2 py-1 text-slate-300">Zamknij</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input required type="number" min="1" value={form.edition_number} onChange={(event) => setForm({ ...form, edition_number: event.target.value })}
                placeholder="Numer edycji" className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm" />
              <input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="Miejsce / tytuł" className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm" />
              <select value={form.host_user_id} onChange={(event) => setForm({ ...form, host_user_id: event.target.value, host_overridden: true })}
                className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm">
                <option value="">Domyślnie poprzedni host</option>
                {profiles.map((item) => <option key={item.id} value={item.id}>{item.display_name || item.id}</option>)}
              </select>
              <input required type="number" min="1" max="20" value={form.heats_count} onChange={(event) => setForm({ ...form, heats_count: Number(event.target.value) })}
                placeholder="Liczba heatów" className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm" />
              <select value={form.qualifiers_rule} onChange={(event) => setForm({ ...form, qualifiers_rule: event.target.value as typeof form.qualifiers_rule })}
                className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm">
                <option value="ceil_half">ceil_half</option><option value="floor_half">floor_half</option><option value="custom">custom</option>
              </select>
              <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as editions['status'] })}
                className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm">
                {(['draft','submissions_open','submissions_review','heats_draw','heats_voting','heats_show','final_draw','final_voting','final_show','results_published'] as const).map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </div>
            {message && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{message}</div>}
            <button disabled={saving} type="submit" className="w-full rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-4 py-2.5 text-sm font-bold text-fuchsia-100">
              {saving ? 'Tworzenie...' : 'Utwórz edycję'}
            </button>
          </form>
        </div>
      )}
      {items.map((edition) => (
        <Link key={edition.id} to={`/editions/${edition.id}`}
          className="adsc-card flex items-center gap-4 rounded-2xl p-4 transition hover:border-cyan-400/30 hover:bg-white/[0.06]">
          <div className="flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/5">
            {edition.host?.country?.flag_url
              ? <img src={edition.host.country.flag_url} alt="" className="h-full w-full object-cover" />
              : <Crown className="h-7 w-7 text-amber-300" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-extrabold text-white">ADSC {String(edition.edition_number).padStart(2, '0')}</div>
            <div className="mt-1 truncate text-sm text-slate-400">{edition.title}</div>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-cyan-400" />
        </Link>
      ))}
      {!items.length && <div className="adsc-card rounded-2xl p-6 text-sm text-slate-400">Brak edycji.</div>}
    </div>
  );
}

export function EditionDetailPage() {
  const { id } = useParams();
  const { profile } = useAuthAndProfile();
  const [edition, setEdition] = useState<editions | null>(null);
  const [heatList, setHeatList] = useState<heats[]>([]);
  const [entriesList, setEntriesList] = useState<entries[]>([]);
  const [songsList, setSongsList] = useState<entry_songs[]>([]);
  const [liveVotes, setLiveVotes] = useState<Array<votes & { items: vote_items[] }>>([]);
  const [heatRules, setHeatRules] = useState<heat_point_rules[]>([]);
  const [adminMode, setAdminMode] = useState(false);
  const [adminMessage, setAdminMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    void (async () => {
      const [{ data: editionData }, { data: heatsData }] = await Promise.all([
        supabase.from('editions').select('*').eq('id', id).maybeSingle(),
        supabase.from('heats').select('*').eq('edition_id', id).order('heat_number'),
      ]);
      setEdition((editionData as unknown as editions) ?? null);
      setHeatList((heatsData ?? []) as unknown as heats[]);
      const heatIds = ((heatsData ?? []) as unknown as heats[]).map((heat) => heat.id);
      if (heatIds.length) {
        const { data: ruleData } = await supabase.from('heat_point_rules').select('*').in('heat_id', heatIds);
        setHeatRules((ruleData ?? []) as unknown as heat_point_rules[]);
      }
      const [{ data: entryData }, { data: voteData }] = await Promise.all([
        supabase.from('entries').select('*').eq('edition_id', id),
        heatIds.length
          ? supabase.from('votes').select('*').in('heat_id', heatIds)
          : Promise.resolve({ data: [] }),
      ]);
      const entryRows = (entryData ?? []) as unknown as entries[];
      setEntriesList(entryRows);
      if (entryRows.length) {
        const entryIds = entryRows.map((entry) => entry.id);
        const { data: songData } = await supabase.from('entry_songs').select('*').in('entry_id', entryIds);
        setSongsList((songData ?? []) as unknown as entry_songs[]);
      }
      const voteRows = (voteData ?? []) as unknown as votes[];
      if (voteRows.length) {
        const voteIds = voteRows.map((vote) => vote.id);
        const { data: itemData } = await supabase.from('vote_items').select('*').in('vote_id', voteIds);
        setLiveVotes(voteRows.map((vote) => ({
          ...vote,
          items: ((itemData ?? []) as unknown as vote_items[]).filter((item) => item.vote_id === vote.id),
        })));
      } else {
        setLiveVotes([]);
      }
    })();
  }, [id]);

  async function updateEdition(patch: Partial<editions>) {
    if (!edition) return;
    setAdminMessage(null);
    const { error } = await supabase.from('editions').update(patch).eq('id', edition.id);
    if (error) setAdminMessage(error.message);
    else {
      setEdition({ ...edition, ...patch });
      setAdminMessage('Ustawienia edycji zapisane.');
    }
  }

  async function updateEntry(entryId: string, patch: Partial<entries>) {
    setAdminMessage(null);
    const { error } = await supabase.from('entries').update(patch).eq('id', entryId);
    if (error) setAdminMessage(error.message);
    else {
      setEntriesList((items) => items.map((item) => item.id === entryId ? { ...item, ...patch } : item));
      setAdminMessage('Zgłoszenie zaktualizowane.');
    }
  }

  async function updateSong(songId: string, patch: Partial<entry_songs>) {
    setAdminMessage(null);
    const { error } = await supabase.from('entry_songs').update(patch).eq('id', songId);
    if (error) setAdminMessage(error.message);
    else setSongsList((items) => items.map((item) => item.id === songId ? { ...item, ...patch } : item));
  }

  async function updateHeat(heatId: string, patch: Partial<heats>) {
    setAdminMessage(null);
    const { error } = await supabase.from('heats').update(patch).eq('id', heatId);
    if (error) setAdminMessage(error.message);
    else setHeatList((items) => items.map((item) => item.id === heatId ? { ...item, ...patch } : item));
  }

  async function updateHeatRule(ruleId: string, points: number) {
    const { error } = await supabase.from('heat_point_rules').update({ points }).eq('id', ruleId);
    if (error) setAdminMessage(error.message);
    else setHeatRules((items) => items.map((item) => item.id === ruleId ? { ...item, points } : item));
  }

  async function closeBookmaker() {
    if (!edition) return;
    setAdminMessage(null);
    const { error } = await supabase.rpc('close_bookmaker_and_publish', { p_edition_id: edition.id });
    setAdminMessage(error?.message ?? 'Bukmacherka zamknięta i notowania opublikowane.');
  }

  async function applyDsq(entry: entries) {
    if (!edition) return;
    const reason = window.prompt('Powód DSQ:', entry.dsq_reason ?? 'Brak głosu')?.trim();
    if (!reason) return;
    setAdminMessage(null);
    const { error } = await supabase.rpc('apply_dsq_for_missing_vote', {
      p_edition_id: edition.id,
      p_user_id: entry.user_id,
      p_reason: reason,
    });
    if (error) setAdminMessage(error.message);
    else {
      setEntriesList((items) => items.map((item) => item.id === entry.id ? { ...item, is_dsq: true, dsq_reason: reason } : item));
      setAdminMessage('DSQ nadane; punkty zostaną zerowane zgodnie z RPC.');
    }
  }

  async function publishResults() {
    if (!edition) return;
    await updateEdition({ status: 'results_published', results_published_at: new Date().toISOString() });
    const { error } = await supabase.from('discord_notifications').insert({
      event_type: 'results_published',
      channel_key: 'results',
      payload: { edition_id: edition.id, edition_number: edition.edition_number },
      status: 'pending',
    });
    if (error) setAdminMessage(error.message);
  }

  if (!edition) return <div className="adsc-card rounded-2xl p-6 text-sm text-slate-400">Wczytywanie edycji...</div>;

  const schedule = [
    ['Zgłoszenia otwarte', edition.submissions_opens_at],
    ['Zgłoszenia zamknięte', edition.submissions_closes_at],
    ['Głosowanie heatów otwarte', edition.heats_voting_opens_at],
    ['Głosowanie heatów zamknięte', edition.heats_voting_closes_at],
    ['Głosowanie finału otwarte', edition.final_voting_opens_at],
    ['Głosowanie finału zamknięte', edition.final_voting_closes_at],
    ['Publikacja wyników', edition.results_published_at],
  ] as const;

  return (
    <div className="space-y-5">
      {profile?.role === 'admin' && (
        <button type="button" onClick={() => setAdminMode((active) => !active)}
          className={`w-full rounded-xl px-4 py-3 text-sm font-bold ${adminMode ? 'border border-rose-400/40 bg-rose-500/15 text-rose-100' : 'border border-fuchsia-400/35 bg-fuchsia-500/10 text-fuchsia-100'}`}>
          {adminMode ? 'Wyłącz tryb modyfikacji i pełnej władzy' : 'Tryb modyfikacji i pełni władzy'}
        </button>
      )}

      {adminMode && profile?.role === 'admin' && (
        <section className="adsc-card rounded-2xl p-5 space-y-5">
          <h2 className="text-lg font-bold text-white">Pełne zarządzanie edycją</h2>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <select value={edition.status} onChange={(event) => void updateEdition({ status: event.target.value as editions['status'] })}
              className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm">
              {(['draft','submissions_open','submissions_review','heats_draw','heats_voting','heats_show','final_draw','final_voting','final_show','results_published'] as const).map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
            <input type="number" min="1" value={edition.heats_count} onChange={(event) => void updateEdition({ heats_count: Number(event.target.value) })}
              className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm" placeholder="Liczba heatów" />
            <select value={edition.qualifiers_rule} onChange={(event) => void updateEdition({ qualifiers_rule: event.target.value as editions['qualifiers_rule'] })}
              className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-sm">
              <option value="ceil_half">ceil_half</option><option value="floor_half">floor_half</option><option value="custom">custom</option>
            </select>
            <input value={edition.host_user_id ?? ''} onChange={(event) => void updateEdition({ host_user_id: event.target.value || null, host_overridden: true })}
              className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm" placeholder="Host — ID profilu" />
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {([
              ['submissions_opens_at', 'Zgłoszenia — otwarcie'],
              ['submissions_closes_at', 'Zgłoszenia — zamknięcie'],
              ['heats_voting_opens_at', 'Heat — głosowanie od'],
              ['heats_voting_closes_at', 'Heat — głosowanie do'],
              ['final_voting_opens_at', 'Finał — głosowanie od'],
              ['final_voting_closes_at', 'Finał — głosowanie do'],
            ] as const).map(([key, label]) => (
              <label key={key} className="text-[11px] text-slate-400">
                {label}
                <input type="datetime-local" value={edition[key] ? new Date(edition[key] as string).toISOString().slice(0, 16) : ''}
                  onChange={(event) => void updateEdition({ [key]: event.target.value ? new Date(event.target.value).toISOString() : null } as Partial<editions>)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1.5 text-xs text-white" />
              </label>
            ))}
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <button type="button" onClick={() => void updateEdition({ bookmaker_open: !edition.bookmaker_open })}
              className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs font-bold text-cyan-100">
              {edition.bookmaker_open ? 'Zamknij bukmacherkę' : 'Otwórz bukmacherkę'}
            </button>
            <button type="button" onClick={() => void closeBookmaker()}
              className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-100">
              Zamknij i opublikuj
            </button>
            <button type="button" onClick={() => void publishResults()}
              className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100">
              Opublikuj wyniki i wyślij bota
            </button>
          </div>

          <div>
            <h3 className="mb-2 font-bold text-white">Zgłoszenia i utwory</h3>
            <div className="space-y-2">
              {entriesList.map((entry) => (
                <div key={entry.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="grid gap-2 md:grid-cols-[1fr_150px_150px_100px]">
                    <div className="text-sm font-bold text-white">{entry.id.slice(0, 8)}</div>
                    <select value={entry.status} onChange={(event) => void updateEntry(entry.id, { status: event.target.value as entries['status'] })}
                      className="rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-xs">
                      {(['draft','submitted','accepted','rejected','withdrawn'] as const).map((status) => <option key={status} value={status}>{status}</option>)}
                    </select>
                    <select value={entry.selection_type} onChange={(event) => void updateEntry(entry.id, { selection_type: event.target.value as entries['selection_type'] })}
                      className="rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-xs">
                      <option value="internal">internal</option><option value="preselection">preselection</option>
                    </select>
                    <button type="button" onClick={() => void applyDsq(entry)}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-xs font-bold text-rose-200">
                      {entry.is_dsq ? 'DSQ' : 'Nadaj DSQ'}
                    </button>
                  </div>
                  <div className="mt-2 grid gap-2 md:grid-cols-3">
                    {songsList.filter((song) => song.entry_id === entry.id).map((song) => (
                      <div key={song.id} className="grid gap-2 rounded-lg border border-white/5 p-2">
                        <input value={song.title} onChange={(event) => void updateSong(song.id, { title: event.target.value })}
                          className="rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1.5 text-xs" />
                        <input type="number" value={song.recap_timestamp_sec ?? 0}
                          onChange={(event) => void updateSong(song.id, { recap_timestamp_sec: Number(event.target.value) })}
                          className="rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1.5 text-xs" placeholder="Sekundy M:SS" />
                        <label className="flex items-center gap-2 text-xs text-slate-300">
                          <input type="checkbox" checked={song.is_approved_for_edition}
                            onChange={(event) => void updateSong(song.id, { is_approved_for_edition: event.target.checked })} /> Zatwierdzony
                        </label>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <select value={entry.heat_id ?? ''} onChange={(event) => void updateEntry(entry.id, { heat_id: event.target.value || null })}
                      className="rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-xs">
                      <option value="">Bez heatu / finał</option>
                      {heatList.map((heat) => <option key={heat.id} value={heat.id}>{heat.name}</option>)}
                    </select>
                    <input type="number" min="1" value={entry.running_order ?? ''} placeholder="Kolejność startowa"
                      onChange={(event) => void updateEntry(entry.id, { running_order: event.target.value ? Number(event.target.value) : null })}
                      className="rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1.5 text-xs" />
                    <label className="flex items-center gap-2 rounded-lg border border-white/10 px-2 py-1.5 text-xs text-slate-300">
                      <input type="checkbox" checked={entry.qualified_to_final}
                        onChange={(event) => void updateEntry(entry.id, { qualified_to_final: event.target.checked })} /> Awans do finału
                    </label>
                  </div>
                </div>
              ))}
              {!entriesList.length && <p className="text-sm text-slate-400">Brak zgłoszeń.</p>}
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-bold text-white">Heaty i kolejność finału</h3>
            <div className="grid gap-2 md:grid-cols-2">
              {heatList.map((heat) => (
                <div key={heat.id} className="grid gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 sm:grid-cols-2">
                  <input value={heat.name} onChange={(event) => void updateHeat(heat.id, { name: event.target.value })}
                    className="rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1.5 text-xs" />
                  <input type="number" value={heat.qualifiers_count ?? ''} placeholder="Awanse"
                    onChange={(event) => void updateHeat(heat.id, { qualifiers_count: event.target.value ? Number(event.target.value) : null, qualifiers_manual_override: true })}
                    className="rounded-lg border border-white/10 bg-slate-950/70 px-2 py-1.5 text-xs" />
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={heat.voting_open} onChange={(event) => void updateHeat(heat.id, { voting_open: event.target.checked })} /> Głosowanie
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={heat.results_published} onChange={(event) => void updateHeat(heat.id, { results_published: event.target.checked })} /> Wyniki
                  </label>
                  <div className="sm:col-span-2 flex flex-wrap gap-1.5">
                    {heatRules.filter((rule) => rule.heat_id === heat.id).sort((a, b) => a.rank_position - b.rank_position).map((rule) => (
                      <label key={rule.id} className="flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] text-slate-400">
                        #{rule.rank_position}
                        <input type="number" value={rule.points} onChange={(event) => void updateHeatRule(rule.id, Number(event.target.value))}
                          className="w-12 rounded border border-white/10 bg-slate-950 px-1 py-0.5 text-center text-white" />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-2 font-bold text-white">Głosy na żywo (admin)</h3>
            {liveVotes.length ? liveVotes.map((vote) => (
              <div key={vote.id} className="mb-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-slate-300">
                <div className="font-bold text-cyan-200">{vote.vote_bucket} • {vote.submitted_at ? new Date(vote.submitted_at).toLocaleString() : 'Bez daty'}</div>
                <div className="mt-1">{vote.items.map((item) => `#${item.rank_position}: ${item.points_awarded} pkt${item.zeroed_by_dsq ? ' (DSQ)' : ''}`).join(' • ')}</div>
              </div>
            )) : <p className="text-sm text-slate-400">Brak oddanych głosów lub brak aktywnego heatu.</p>}
          </div>
          {adminMessage && <div className="rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs text-cyan-100">{adminMessage}</div>}
        </section>
      )}
      <section className="adsc-card rounded-2xl p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold text-white">ADSC {String(edition.edition_number).padStart(2, '0')}</h1>
            <p className="mt-1 text-sm text-slate-400">{edition.title}</p>
          </div>
          {profile?.role === 'admin' && <button type="button" className="rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 px-3 py-2 text-xs font-bold text-fuchsia-100">Zmień hosta</button>}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-slate-300">Etap: <strong className="text-cyan-200">{edition.status}</strong></div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-slate-300">Heaty: <strong className="text-white">{edition.heats_count}</strong></div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-slate-300">Bukmacherka: <strong className="text-emerald-200">{edition.bookmaker_published ? 'opublikowana' : edition.bookmaker_open ? 'otwarta' : 'zamknięta'}</strong></div>
        </div>
        {profile?.banned_until_edition_number && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            Ban DSQ do edycji #{profile.banned_until_edition_number} włącznie
          </div>
        )}
      </section>

      <section className="adsc-card rounded-2xl p-5">
        <h2 className="flex items-center gap-2 font-bold text-white"><CalendarDays className="h-5 w-5 text-cyan-400" /> Harmonogram</h2>
        <div className="mt-3 divide-y divide-white/5">
          {schedule.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="text-slate-300">{label}</span>
              <span className="text-right text-slate-400">{value ? new Date(value).toLocaleString() : 'Nieustalone'}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="adsc-card rounded-2xl p-5">
        <h2 className="font-bold text-white">Głosowanie i rankingi</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <button type="button" className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left text-sm text-white">Cała edycja</button>
          {heatList.filter((heat) => !heat.is_final).map((heat) => (
            <button key={heat.id} type="button" className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left text-sm text-white">{heat.name}</button>
          ))}
          {heatList.some((heat) => heat.is_final) && <button type="button" className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-left text-sm text-amber-100">Finał</button>}
        </div>
      </section>
    </div>
  );
}
