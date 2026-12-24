import { useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react';
import { Card, FeedbackNotice, Notice, type Feedback } from './ui';
import type { AboutFaq, AboutRule, AboutSections, AboutStep } from '../lib/aboutContent';
import { errorMessage, youtubeId } from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';

type EditorProps<T> = {
  value: T;
  onSave: (value: T) => Promise<void>;
  onClose: () => void;
};

const fieldClass = `${inputClass} mt-1 w-full`;

/** Wspólna rama edytora: zapis, anulowanie i komunikaty. */
function EditorForm<T>({ draft, initial, validate, onSave, onClose, children }: {
  draft: T;
  initial: T;
  /** Treść błędu albo null, gdy można zapisać. */
  validate: () => string | null;
  onSave: (value: T) => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = validate();
    if (problem) return setFeedback({ tone: 'warning', text: problem });
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(draft);
      onClose();
    } catch (error) {
      setFeedback({ tone: 'danger', text: errorMessage(error) });
      setSaving(false);
    }
  }

  function cancel() {
    if (!dirty || window.confirm('Odrzucić niezapisane zmiany?')) onClose();
  }

  return (
    <Card>
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        {children}
        <FeedbackNotice feedback={feedback} />
        <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
          <button type="submit" disabled={saving || !dirty} className={buttonClass.primary}>
            <Save className="h-4 w-4" /> {saving ? 'Zapisywanie...' : 'Zapisz'}
          </button>
          <button type="button" disabled={saving} onClick={cancel} className={buttonClass.ghost}>Anuluj</button>
        </div>
      </form>
    </Card>
  );
}

/** Lista z dodawaniem, usuwaniem i zmianą kolejności; pola pozycji rysuje `renderItem`. */
function ItemsEditor<T>({ items, onChange, empty, itemLabel, addLabel, renderItem }: {
  items: T[];
  onChange: (items: T[]) => void;
  empty: () => T;
  itemLabel: string;
  addLabel: string;
  renderItem: (item: T, update: (patch: Partial<T>) => void) => ReactNode;
}) {
  // Stałe klucze, żeby pole nie traciło kursora przy zmianie kolejności.
  const [keys, setKeys] = useState(() => items.map((_, index) => index));

  function move(index: number, offset: number) {
    const swap = <V,>(list: V[]) => {
      const next = [...list];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    };
    setKeys(swap(keys));
    onChange(swap(items));
  }

  function remove(index: number) {
    if (!window.confirm(`Usunąć: ${itemLabel.toLowerCase()} ${index + 1}?`)) return;
    setKeys(keys.filter((_, position) => position !== index));
    onChange(items.filter((_, position) => position !== index));
  }

  function add() {
    setKeys([...keys, Math.max(-1, ...keys) + 1]);
    onChange([...items, empty()]);
  }

  return (
    <>
      <ol className="space-y-3">
        {items.map((item, index) => {
          const name = `${itemLabel} ${index + 1}`;
          return (
            <li key={keys[index]} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <fieldset className="space-y-3">
                <legend className="sr-only">{name}</legend>
                <div className="flex items-center gap-2">
                  <span className="mr-auto text-sm font-bold text-cyan-300" aria-hidden="true">{name}</span>
                  <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className={buttonClass.ghost} aria-label={`${name}: przesuń wyżej`}><ArrowUp className="h-4 w-4" /></button>
                  <button type="button" disabled={index === items.length - 1} onClick={() => move(index, 1)} className={buttonClass.ghost} aria-label={`${name}: przesuń niżej`}><ArrowDown className="h-4 w-4" /></button>
                  <button type="button" onClick={() => remove(index)} className={buttonClass.danger} aria-label={`${name}: usuń`}><Trash2 className="h-4 w-4" /></button>
                </div>
                {renderItem(item, (patch) => onChange(items.map((current, position) => position === index ? { ...current, ...patch } : current)))}
              </fieldset>
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={add} className={buttonClass.secondary}><Plus className="h-4 w-4" /> {addLabel}</button>
    </>
  );
}

function TextField({ label, value, onChange, rows, hint }: { label: string; value: string; onChange: (value: string) => void; rows?: number; hint?: string }) {
  return (
    <label className="block text-xs text-slate-400">{label}
      {rows
        ? <textarea value={value} rows={rows} onChange={(event) => onChange(event.target.value)} className={fieldClass} />
        : <input value={value} onChange={(event) => onChange(event.target.value)} className={fieldClass} />}
      {hint && <span className="mt-1 block">{hint}</span>}
    </label>
  );
}

const filled = (...values: string[]) => values.every((value) => value.trim());

export function IntroEditor({ value, onSave, onClose }: EditorProps<AboutSections['intro']>) {
  const [draft, setDraft] = useState(value);
  return (
    <EditorForm draft={draft} initial={value} onSave={onSave} onClose={onClose}
      validate={() => {
        if (!filled(draft.title, draft.text)) return 'Uzupełnij nagłówek i opis.';
        if (draft.video_url.trim() && !youtubeId(draft.video_url)) return 'Podaj poprawny link do filmu na YouTube albo zostaw pole puste.';
        return null;
      }}>
      <TextField label="Nagłówek" value={draft.title} onChange={(title) => setDraft({ ...draft, title })} />
      <TextField label="Opis" rows={8} value={draft.text} onChange={(text) => setDraft({ ...draft, text })} hint="Pusta linia zaczyna nowy akapit." />
      <TextField label="Link do filmu (YouTube)" value={draft.video_url} onChange={(video_url) => setDraft({ ...draft, video_url })} hint="Bez linku na stronie widać zapowiedź filmu." />
    </EditorForm>
  );
}

export function StepsEditor({ value, onSave, onClose }: EditorProps<AboutSections['steps']>) {
  const [draft, setDraft] = useState(value);
  return (
    <EditorForm draft={draft} initial={value} onSave={onSave} onClose={onClose}
      validate={() => draft.items.every((item) => filled(item.title, item.text)) ? null : 'Każdy kafelek musi mieć tytuł i treść.'}>
      <ItemsEditor<AboutStep> items={draft.items} onChange={(items) => setDraft({ items })} empty={() => ({ title: '', text: '' })}
        itemLabel="Kafelek" addLabel="Dodaj kafelek"
        renderItem={(item, update) => (
          <>
            <TextField label="Tytuł" value={item.title} onChange={(title) => update({ title })} />
            <TextField label="Treść" rows={3} value={item.text} onChange={(text) => update({ text })} />
          </>
        )} />
    </EditorForm>
  );
}

export function RulesEditor({ value, onSave, onClose }: EditorProps<AboutSections['rules']>) {
  const [draft, setDraft] = useState(value);
  return (
    <EditorForm draft={draft} initial={value} onSave={onSave} onClose={onClose}
      validate={() => draft.items.every((item) => filled(item.text)) ? null : 'Uzupełnij albo usuń puste punkty.'}>
      <Notice>Numery punktów wynikają z kolejności. Jeśli ją zmienisz, popraw też odwołania w treści, np. „punkty 7. oraz 12.”.</Notice>
      <ItemsEditor<AboutRule> items={draft.items} onChange={(items) => setDraft({ items })} empty={() => ({ text: '', show_banned: false })}
        itemLabel="Punkt" addLabel="Dodaj punkt"
        renderItem={(item, update) => (
          <>
            <TextField label="Treść" rows={3} value={item.text} onChange={(text) => update({ text })} />
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input type="checkbox" checked={item.show_banned} onChange={(event) => update({ show_banned: event.target.checked })} />
              Pokaż pod tym punktem listę zbanowanych artystów (tworzy się sama z bazy)
            </label>
          </>
        )} />
    </EditorForm>
  );
}

export function FaqEditor({ value, onSave, onClose }: EditorProps<AboutSections['faq']>) {
  const [draft, setDraft] = useState(value);
  return (
    <EditorForm draft={draft} initial={value} onSave={onSave} onClose={onClose}
      validate={() => draft.items.every((item) => filled(item.question, item.answer)) ? null : 'Każda pozycja musi mieć pytanie i odpowiedź.'}>
      <ItemsEditor<AboutFaq> items={draft.items} onChange={(items) => setDraft({ items })} empty={() => ({ question: '', answer: '' })}
        itemLabel="Pytanie" addLabel="Dodaj pytanie"
        renderItem={(item, update) => (
          <>
            <TextField label="Pytanie" value={item.question} onChange={(question) => update({ question })} />
            <TextField label="Odpowiedź" rows={3} value={item.answer} onChange={(answer) => update({ answer })} />
          </>
        )} />
    </EditorForm>
  );
}
