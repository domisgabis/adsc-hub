import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Crown, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import { loadCountries } from '../lib/data';
import { EDITION_MILESTONES, type MilestoneKey } from '../lib/editionStage';
import { findEditionWinner } from '../lib/results';
import {
  defaultPointsFor, EDITION_STATUSES, editionName, errorMessage, fromLocalInputValue,
  QUALIFIERS_RULE_LABELS, STATUS_LABELS,
} from '../lib/format';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { FeedbackNotice, Loading, type Feedback } from '../components/ui';
import type { countries, editions, qualifiers_rule_enum } from '../types/database';

type EditionRow = editions & { hostCountry: countries | null; hostName: string | null };

async function loadEditionRows(): Promise<EditionRow[]> {
  const { data, error } = await supabase.from('editions').select('*').order('edition_number', { ascending: false });
  if (error) throw error;
  const rows = data ?? [];
  const hostIds = Array.from(new Set(rows.map((edition) => edition.host_user_id).filter((id): id is string => Boolean(id))));
  const { data: hosts } = hostIds.length
    ? await supabase.from('profiles').select('id,display_name,country_id').in('id', hostIds)
    : { data: [] as Array<{ id: string; display_name: string; country_id: number | null }> };
  const countryMap = await loadCountries((hosts ?? []).map((host) => host.country_id).filter((id): id is number => id != null));
  const hostMap = new Map((hosts ?? []).map((host) => [host.id, host]));
  return rows.map((edition) => {
    const host = edition.host_user_id ? hostMap.get(edition.host_user_id) : undefined;
    return {
      ...edition,
      hostName: host?.display_name ?? null,
      hostCountry: host?.country_id ? countryMap.get(host.country_id) ?? null : null,
    };
  });
}

export function EditionsPage() {
  const { profile } = useAuthAndProfile();
  const [items, setItems] = useState<EditionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const reload = useCallback(async () => {
    try {
      setItems(await loadEditionRows());
    } catch (loadError) {
      setError(errorMessage(loadError));
      setItems([]);
    }
  }, []);

  useLoad(reload);

  if (!items) return <Loading label="Wczytywanie edycji..." />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-white">Edycje</h1>
        {can.fullPower(profile?.role) && (
          <button type="button" onClick={() => setCreateOpen(true)} className={buttonClass.accent}>
            <Plus className="h-4 w-4" /> Dodaj nową edycję
          </button>
        )}
      </div>
      <FeedbackNotice feedback={feedback} />
      {error && <FeedbackNotice feedback={{ tone: 'danger', text: error }} />}
      {createOpen && (
        <CreateEditionDialog
          latest={items[0] ?? null}
          onClose={() => setCreateOpen(false)}
          onCreated={(message) => {
            setCreateOpen(false);
            setFeedback({ tone: 'success', text: message });
            void reload();
          }}
        />
      )}
      {items.map((edition) => (
        <Link key={edition.id} to={`/editions/${edition.id}`}
          className="adsc-card flex items-center gap-4 rounded-2xl p-4 transition hover:border-cyan-400/30 hover:bg-white/[0.06]">
          <div className="flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/5">
            {edition.hostCountry?.flag_url
              ? <img src={edition.hostCountry.flag_url} alt={edition.hostCountry.name} className="h-full w-full object-cover" />
              : <Crown className="h-7 w-7 text-amber-300" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-extrabold text-white">{editionName(edition.edition_number)}</div>
            <div className="mt-0.5 truncate text-sm text-slate-400">
              {edition.title || (edition.hostCountry ? `Host: ${edition.hostCountry.name}` : 'Miejsce nieustalone')}
            </div>
            {edition.status !== 'results_published' && <div className="mt-1 text-xs font-semibold text-cyan-300">{STATUS_LABELS[edition.status]}</div>}
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-cyan-400" />
        </Link>
      ))}
      {!items.length && <div className="adsc-card rounded-2xl p-6 text-sm text-slate-400">Brak edycji.</div>}
    </div>
  );
}

function CreateEditionDialog({ latest, onClose, onCreated }: {
  latest: EditionRow | null;
  onClose: () => void;
  onCreated: (message: string) => void;
}) {
  const [profiles, setProfiles] = useState<Array<{ id: string; label: string }>>([]);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    edition_number: String((latest?.edition_number ?? 0) + 1),
    title: '',
    location: '',
    views_limit: '',
    song_release_from: '',
    song_release_to: '',
    host_user_id: '',
    heats_count: 4,
    qualifiers_rule: 'ceil_half' as qualifiers_rule_enum,
    status: 'draft' as editions['status'],
    schedule: Object.fromEntries(EDITION_MILESTONES.map(({ key }) => [key, ''])) as Record<MilestoneKey, string>,
  });

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data } = await supabase.from('profiles').select('id,display_name,country_id').order('display_name');
      const rows = data ?? [];
      const countryMap = await loadCountries(rows.map((row) => row.country_id).filter((id): id is number => id != null));
      if (!active) return;
      setProfiles(rows.map((row) => ({
        id: row.id,
        label: `${row.display_name ?? row.id}${row.country_id ? ` (${countryMap.get(row.country_id)?.name ?? '?'})` : ''}`,
      })));
      if (!latest) return;
      const winner = await findEditionWinner(latest);
      if (!active) return;
      if (winner) {
        const winnerId = winner.userId;
        if (winnerId) setForm((current) => current.host_user_id ? current : { ...current, host_user_id: winnerId });
        setSuggestion(`Podpowiedź: zwycięzca ${editionName(latest.edition_number)} — ${winner.displayName ?? 'uczestnik'}${winner.countryName ? ` (${winner.countryName})` : ''}.`);
      } else {
        setSuggestion(`Nie udało się ustalić zwycięzcy ${editionName(latest.edition_number)} (brak wyników finału) — wybierz hosta ręcznie.`);
      }
    })();
    return () => { active = false; };
  }, [latest]);

  async function createEdition(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    const editionNumber = Number(form.edition_number);
    if (!Number.isInteger(editionNumber) || editionNumber < 1) {
      setFeedback({ tone: 'danger', text: 'Podaj poprawny numer edycji.' });
      return;
    }
    if (!Number.isInteger(form.heats_count) || form.heats_count < 1 || form.heats_count > 12) {
      setFeedback({ tone: 'danger', text: 'Liczba heatów musi mieścić się w zakresie 1–12.' });
      return;
    }
    setSaving(true);
    const schedule = Object.fromEntries(EDITION_MILESTONES.map(({ key }) => [key, fromLocalInputValue(form.schedule[key])]));
    const { data: edition, error: editionError } = await supabase
      .from('editions')
      .insert({
        edition_number: editionNumber,
        title: form.title.trim(),
        location: form.location.trim() || null,
        views_limit: form.views_limit ? Number(form.views_limit) : null,
        song_release_from: form.song_release_from || null,
        song_release_to: form.song_release_to || null,
        host_user_id: form.host_user_id || null,
        host_overridden: false,
        heats_count: form.heats_count,
        qualifiers_rule: form.qualifiers_rule,
        status: form.status,
        bookmaker_open: false,
        bookmaker_published: false,
        ...schedule,
      })
      .select('*')
      .single();
    if (editionError || !edition) {
      setSaving(false);
      setFeedback({ tone: 'danger', text: editionError?.message ?? 'Nie udało się utworzyć edycji.' });
      return;
    }

    const heatRows = [
      ...Array.from({ length: form.heats_count }, (_, index) => ({
        edition_id: edition.id,
        name: `Heat ${index + 1}`,
        heat_number: index + 1,
        is_final: false,
      })),
      { edition_id: edition.id, name: 'Finał', heat_number: form.heats_count + 1, is_final: true },
    ].map((heat) => ({ ...heat, qualifiers_count: null, qualifiers_manual_override: false, voting_open: false, results_published: false }));

    const rollback = async (message: string) => {
      await supabase.from('editions').delete().eq('id', edition.id);
      setSaving(false);
      setFeedback({ tone: 'danger', text: `${message} Zmiany zostały wycofane.` });
    };

    const { data: heats, error: heatsError } = await supabase.from('heats').insert(heatRows).select('id');
    if (heatsError || !heats) return rollback(`Błąd tworzenia heatów: ${heatsError?.message ?? 'brak danych'}.`);

    const points = defaultPointsFor(10);
    const rules = heats.flatMap((heat) => points.map((value, index) => ({ heat_id: heat.id, rank_position: index + 1, points: value })));
    const { error: rulesError } = await supabase.from('heat_point_rules').insert(rules);
    if (rulesError) return rollback(`Błąd tworzenia punktacji: ${rulesError.message}.`);

    setSaving(false);
    onCreated(`Utworzono ${editionName(editionNumber)} z ${form.heats_count} heatami, finałem i domyślną punktacją 12-10-8…`);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="create-edition-title">
      <form onSubmit={createEdition} className="adsc-card max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <h2 id="create-edition-title" className="text-lg font-bold text-white">Nowa edycja</h2>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>Zamknij</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-400">Numer edycji
            <input required type="number" min="1" value={form.edition_number}
              onChange={(event) => setForm({ ...form, edition_number: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400">Slogan / podtytuł
            <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })}
              className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">Miejsce organizacji
            <input value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })}
              placeholder="np. Air Albania Stadium, Tirana, Albania" className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">Limit wyświetleń (puste = bez limitu)
            <input type="number" min="1" step="1" value={form.views_limit} onChange={(event) => setForm({ ...form, views_limit: event.target.value })}
              placeholder="np. 1000000" className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400">Data wydania piosenki — od (włącznie)
            <input type="date" max={form.song_release_to || undefined} value={form.song_release_from}
              onChange={(event) => setForm({ ...form, song_release_from: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400">Data wydania piosenki — do (włącznie)
            <input type="date" min={form.song_release_from || undefined} value={form.song_release_to}
              onChange={(event) => setForm({ ...form, song_release_to: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">Host (jego piosenka trafia od razu do finału)
            <select value={form.host_user_id} onChange={(event) => setForm({ ...form, host_user_id: event.target.value })}
              className={`mt-1 w-full ${selectClass}`}>
              <option value="">— brak hosta —</option>
              {profiles.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            {suggestion && <span className="mt-1 block text-[11px] text-cyan-300">{suggestion}</span>}
          </label>
          <label className="text-xs text-slate-400">Liczba heatów
            <input required type="number" min="1" max="12" value={form.heats_count}
              onChange={(event) => setForm({ ...form, heats_count: Number(event.target.value) })} className={`mt-1 w-full ${inputClass}`} />
          </label>
          <label className="text-xs text-slate-400">Reguła awansów
            <select value={form.qualifiers_rule} onChange={(event) => setForm({ ...form, qualifiers_rule: event.target.value as qualifiers_rule_enum })}
              className={`mt-1 w-full ${selectClass}`}>
              {Object.entries(QUALIFIERS_RULE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-400 sm:col-span-2">Etap początkowy
            <select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as editions['status'] })}
              className={`mt-1 w-full ${selectClass}`}>
              {EDITION_STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="grid gap-2 rounded-xl border border-white/10 p-3 sm:grid-cols-2">
          <legend className="px-1 text-xs font-bold text-slate-300">Harmonogram (czas lokalny)</legend>
          {EDITION_MILESTONES.map(({ key, label }) => (
            <label key={key} className="text-[11px] text-slate-400">{label}
              <input type="datetime-local" value={form.schedule[key]}
                onChange={(event) => setForm({ ...form, schedule: { ...form.schedule, [key]: event.target.value } })}
                className={`mt-1 w-full ${inputClass} py-1.5 text-xs`} />
            </label>
          ))}
        </fieldset>
        <FeedbackNotice feedback={feedback} />
        <button disabled={saving} type="submit" className={`w-full ${buttonClass.primary}`}>
          {saving ? 'Tworzenie...' : 'Utwórz edycję, heaty i finał'}
        </button>
      </form>
    </div>
  );
}
