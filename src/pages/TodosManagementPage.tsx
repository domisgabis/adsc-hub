import { useCallback, useState, type FormEvent } from 'react';
import { ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { STATUS_LABELS, statusIndex } from '../lib/format';
import { buttonClass, inputClass, selectClass } from '../lib/styles';
import { isTodoTab, TODO_RULES, TODO_STAGES, TODO_TABS, todoTargetLabel } from '../lib/todos';
import { Card, FeedbackNotice, Loading, Modal, Notice, type Feedback } from '../components/ui';
import type { edition_status_enum, todo_rule, todo_types } from '../types/database';

type Draft = Omit<todo_types, 'id' | 'created_at'> & { id: number | null };

const CUSTOM_TARGET = 'custom';
const RULES = Object.keys(TODO_RULES) as todo_rule[];

/** Rodzaje zadań na liście „Do zrobienia” (tylko admin). */
export function TodosManagementPage() {
  const [types, setTypes] = useState<todo_types[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('todo_types').select('*').order('sort_order').order('id');
    if (error) setFeedback({ tone: 'danger', text: error.message });
    setTypes(data ?? []);
  }, []);
  useLoad(load);

  async function setEnabled(type: todo_types, enabled: boolean) {
    const { error } = await supabase.from('todo_types').update({ enabled }).eq('id', type.id);
    if (error) return setFeedback({ tone: 'danger', text: error.message });
    setFeedback({ tone: 'success', text: enabled ? `„${type.name}” znów trafia do uczestników.` : `„${type.name}” wyłączone — zniknęło z list i profili uczestników.` });
    await load();
  }

  async function remove(type: todo_types) {
    if (!window.confirm(`Usunąć rodzaj zadania „${type.name}”? Znikną też wybory uczestników dotyczące tego zadania. Żeby tylko wstrzymać zadanie, odznacz „Włączone”.`)) return;
    const { error } = await supabase.from('todo_types').delete().eq('id', type.id);
    if (error) return setFeedback({ tone: 'danger', text: error.message });
    setFeedback({ tone: 'success', text: `Usunięto „${type.name}”.` });
    await load();
  }

  function create() {
    setDraft({
      id: null, rule: 'manual', name: '', title: '', target: 'start', from_stage: 'submissions_open', until_stage: 'submissions_open',
      default_on: true, enabled: true, sort_order: Math.max(0, ...(types ?? []).map((type) => type.sort_order)) + 10,
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold text-white"><ListChecks className="h-6 w-6 text-cyan-400" /> Zadania uczestników</h1>
        <button type="button" onClick={create} className={buttonClass.primary}><Plus className="h-4 w-4" /> Nowe zadanie</button>
      </div>
      <p className="text-sm text-slate-400">
        Zadania pojawiają się na liście „Do zrobienia” na stronie głównej, gdy edycja wejdzie w wybrany etap, i znikają po wykonaniu,
        po terminie albo gdy uczestnik je usunie. Zmiany działają od razu.
      </p>
      <FeedbackNotice feedback={feedback} />

      {!types ? <Loading label="Wczytywanie zadań..." /> : (
        <div className="space-y-2">
          {types.map((type) => (
            <Card key={type.id} className={`flex flex-wrap items-center gap-x-4 gap-y-3 !p-4 ${type.enabled ? '' : 'opacity-60'}`}>
              <div className="min-w-0 flex-1 basis-72">
                <div className="font-bold text-white">{type.name}</div>
                <div className="text-xs text-slate-400">Na liście: „{type.title}”</div>
                <div className="mt-1 text-xs text-slate-400">
                  {type.from_stage === type.until_stage ? STATUS_LABELS[type.from_stage] : `${STATUS_LABELS[type.from_stage]} → ${STATUS_LABELS[type.until_stage]}`}
                  {' • '}prowadzi do: <span className="break-all">{todoTargetLabel(type.target)}</span>
                  {' • '}{type.default_on ? 'domyślnie zaznaczone' : 'domyślnie odznaczone'}
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-200">
                <input type="checkbox" className="h-4 w-4 accent-cyan-500" checked={type.enabled} onChange={(event) => void setEnabled(type, event.target.checked)} />
                Włączone
              </label>
              <button type="button" onClick={() => setDraft(type)} className={buttonClass.secondary}><Pencil className="h-3.5 w-3.5" /> Edytuj</button>
              <button type="button" onClick={() => void remove(type)} className={buttonClass.danger} aria-label={`Usuń ${type.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
            </Card>
          ))}
          {!types.length && <Card><p className="text-sm text-slate-400">Nie ma żadnych zadań.</p></Card>}
        </div>
      )}

      {draft && (
        <TodoForm initial={draft} onClose={() => setDraft(null)} onSaved={async (name) => {
          setDraft(null);
          setFeedback({ tone: 'success', text: `Zapisano „${name}”.` });
          await load();
        }} />
      )}
    </div>
  );
}

function TodoForm({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: (name: string) => Promise<void> }) {
  const [form, setForm] = useState(initial);
  const [customTarget, setCustomTarget] = useState(isTodoTab(initial.target) ? '' : initial.target);
  const [targetKind, setTargetKind] = useState<string>(isTodoTab(initial.target) ? initial.target : CUSTOM_TARGET);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const rule = TODO_RULES[form.rule];
  const update = (patch: Partial<Draft>) => setForm((current) => ({ ...current, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const name = form.name.trim();
    const title = form.title.trim();
    const target = targetKind === CUSTOM_TARGET ? customTarget.trim() : targetKind;
    if (!name || !title) return setError('Podaj nazwę i treść zadania.');
    if (targetKind === CUSTOM_TARGET && !/^(\/([^/]|$)|https:\/\/)/.test(target)) return setError('Adres musi zaczynać się od / (strona w aplikacji) albo https://.');
    const unknown = (title.match(/\{[^}]*\}/g) ?? []).filter((item) => item !== '{edycja}' && !rule.placeholders.includes(item));
    if (unknown.length) return setError(`Ten warunek nie obsługuje w treści: ${unknown.join(', ')}.`);
    if (statusIndex(form.from_stage) > statusIndex(form.until_stage)) return setError('Etap końcowy nie może być przed początkowym.');
    setSaving(true);
    const row = {
      rule: form.rule, name, title, target, from_stage: form.from_stage, until_stage: form.until_stage,
      default_on: form.default_on, enabled: form.enabled, sort_order: form.sort_order,
    };
    const { error: saveError } = form.id == null
      ? await supabase.from('todo_types').insert(row)
      : await supabase.from('todo_types').update(row).eq('id', form.id);
    setSaving(false);
    if (saveError) return setError(saveError.message);
    await onSaved(name);
  }

  const stageSelect = (label: string, key: 'from_stage' | 'until_stage') => (
    <label className="block text-xs text-slate-400">{label}
      <select value={form[key]} onChange={(event) => update({ [key]: event.target.value as edition_status_enum })} className={`mt-1 w-full ${selectClass}`}>
        {TODO_STAGES.map((stage) => <option key={stage} value={stage}>{STATUS_LABELS[stage]}</option>)}
      </select>
    </label>
  );

  return (
    <Modal title={form.id == null ? 'Nowe zadanie' : 'Edycja zadania'} onClose={onClose} className="max-h-[90vh] max-w-xl overflow-y-auto">
      <form onSubmit={save} className="space-y-3">
        <label className="block text-xs text-slate-400">Nazwa w ustawieniach profilu
          <input value={form.name} maxLength={100} onChange={(event) => update({ name: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
        </label>
        <label className="block text-xs text-slate-400">Treść na liście „Do zrobienia”
          <input value={form.title} maxLength={150} onChange={(event) => update({ title: event.target.value })} className={`mt-1 w-full ${inputClass}`} />
          <span className="mt-1 block text-[11px] text-slate-500">Możesz wstawić: {['{edycja}', ...rule.placeholders].join(', ')}</span>
        </label>
        <label className="block text-xs text-slate-400">Dla kogo i kiedy jest wykonane
          <select value={form.rule} onChange={(event) => update({ rule: event.target.value as todo_rule })} className={`mt-1 w-full ${selectClass}`}>
            {RULES.map((id) => <option key={id} value={id}>{TODO_RULES[id].label}</option>)}
          </select>
          <span className="mt-1 block text-[11px] text-slate-500">{rule.help}</span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {stageSelect('Pojawia się od etapu', 'from_stage')}
          {stageSelect('Znika po etapie', 'until_stage')}
        </div>
        <label className="block text-xs text-slate-400">Prowadzi do
          <select value={targetKind} onChange={(event) => setTargetKind(event.target.value)} className={`mt-1 w-full ${selectClass}`}>
            {TODO_TABS.map((tab) => <option key={tab.value} value={tab.value}>{tab.label}</option>)}
            <option value={CUSTOM_TARGET}>Inny adres…</option>
          </select>
        </label>
        {targetKind === CUSTOM_TARGET && (
          <input value={customTarget} onChange={(event) => setCustomTarget(event.target.value)} placeholder="/about albo https://..." aria-label="Adres" className={`w-full ${inputClass}`} />
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-200">
          <input type="checkbox" className="h-4 w-4 accent-cyan-500" checked={form.default_on} onChange={(event) => update({ default_on: event.target.checked })} />
          Domyślnie zaznaczone w profilach
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-400">Kolejność
          <input type="number" value={form.sort_order} onChange={(event) => update({ sort_order: Math.trunc(Number(event.target.value)) || 0 })} className={`w-24 ${inputClass}`} />
        </label>
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.ghost}>Anuluj</button>
          <button type="submit" disabled={saving} className={buttonClass.primary}>{saving ? 'Zapisywanie...' : 'Zapisz'}</button>
        </div>
      </form>
    </Modal>
  );
}
