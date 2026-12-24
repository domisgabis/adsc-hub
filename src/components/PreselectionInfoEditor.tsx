import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { fromLocalInputValue, toLocalInputValue } from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';
import type { SubmissionView } from '../lib/submissions';
import { FeedbackNotice, Modal, type Feedback } from './ui';

/** Pole daty gubi sekundy, więc nietkniętą wartość odsyłamy dokładnie taką, jaka była. */
function dateValue(input: string, original: string | null): string | null {
  return input === toLocalInputValue(original) ? original : fromLocalInputValue(input);
}

/** Nazwa i daty preselekcji — dla ich właściciela i admina, także po zamknięciu. */
export function PreselectionInfoEditor({ submission, onClose, onSaved }: {
  submission: SubmissionView;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const closed = Boolean(submission.preselection_closed_at);
  const hub = submission.preselection_mode === 'hub';
  const [name, setName] = useState(submission.preselection_name ?? '');
  const [deadline, setDeadline] = useState(toLocalInputValue(submission.preselection_voting_closes_at));
  const [closedAt, setClosedAt] = useState(toLocalInputValue(submission.preselection_closed_at));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    const closedValue = closed ? dateValue(closedAt, submission.preselection_closed_at) : null;
    if (closed && !closedValue) return setFeedback({ tone: 'warning', text: 'Podaj datę zakończenia preselekcji.' });
    setSaving(true);
    const { error } = await supabase.rpc('update_preselection_info', {
      p_submission_id: submission.id,
      p_name: name.trim() || null,
      p_closes_at: dateValue(deadline, submission.preselection_voting_closes_at),
      p_closed_at: closedValue,
    });
    if (error) {
      setSaving(false);
      return setFeedback({ tone: 'danger', text: error.message });
    }
    await onSaved();
    onClose();
  }

  const labelClass = 'block space-y-1 text-xs font-semibold text-slate-300';
  const hintClass = 'block font-normal text-slate-500';
  return (
    <Modal title="Edytuj preselekcje" onClose={onClose} className="max-w-md">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        <label className={labelClass}>
          <span className="block">Nazwa</span>
          <input autoFocus maxLength={100} value={name} onChange={(event) => setName(event.target.value)}
            placeholder={`Preselekcje — ${submission.country?.name ?? ''}`} className={`w-full ${inputClass}`} />
          <span className={hintClass}>Puste pole = nazwa domyślna.</span>
        </label>
        <label className={labelClass}>
          <span className="block">{hub ? 'Termin głosowania' : 'Termin podania wyników'}{closed && ' (opcjonalnie)'}</span>
          <input type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} className={`w-full ${inputClass}`} />
          {!closed && hub && <span className={hintClass}>Po tym terminie nie można już głosować.</span>}
        </label>
        {closed && (
          <label className={labelClass}>
            <span className="block">Data zakończenia</span>
            <input type="datetime-local" required value={closedAt} onChange={(event) => setClosedAt(event.target.value)} className={`w-full ${inputClass}`} />
          </label>
        )}
        <FeedbackNotice feedback={feedback} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.ghost}>Anuluj</button>
          <button type="submit" disabled={saving} className={buttonClass.primary}>{saving ? 'Zapisywanie...' : 'Zapisz'}</button>
        </div>
      </form>
    </Modal>
  );
}
