import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag as FlagIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useCurrentReportSource } from '../hooks/useReportSource';
import { errorMessage } from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';
import { FeedbackNotice, Modal, Notice, type Feedback } from './ui';

/**
 * Flaga „Zgłoś błąd lub uwagę” w navbarze — dostępna z każdej strony. Zgłoszenie
 * zapisuje opis miejsca (np. „Strona artysty: adamusic”) i adres strony.
 */
export function ReportButton({ className = '', onOpen }: { className?: string; onOpen?: () => void }) {
  const source = useCurrentReportSource();
  // Miejsce zapamiętujemy w chwili otwarcia — nie zmienia się w trakcie pisania.
  const [opened, setOpened] = useState<{ label: string; path: string } | null>(null);
  return (
    <>
      <button type="button" onClick={() => { onOpen?.(); setOpened(source); }} title="Zgłoś błąd lub uwagę" aria-label="Zgłoś błąd lub uwagę"
        className={`items-center justify-center rounded-xl border border-white/10 bg-white/5 p-2.5 text-slate-300 transition hover:border-amber-400/40 hover:bg-amber-500/10 hover:text-amber-200 ${className}`}>
        <FlagIcon className="h-4 w-4" />
      </button>
      {/* Portal do <body>: navbar z backdrop-blur ograniczałby position: fixed do siebie. */}
      {opened && createPortal(<ReportModal sourceLabel={opened.label} sourcePath={opened.path} onClose={() => setOpened(null)} />, document.body)}
    </>
  );
}

function ReportModal({ sourceLabel, sourcePath, onClose }: { sourceLabel: string; sourcePath: string; onClose: () => void }) {
  const { user } = useAuthAndProfile();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user) return;
    const text = description.trim();
    if (!text) return setFeedback({ tone: 'warning', text: 'Opisz, czego dotyczy zgłoszenie.' });
    // Tytuł jest opcjonalny — bez niego bierzemy początek opisu.
    const finalTitle = title.trim() || (text.length > 80 ? `${text.slice(0, 77).trimEnd()}…` : text);
    setSending(true);
    setFeedback(null);
    try {
      // Bez .select(): anonimowego zgłoszenia autor nie może potem odczytać (nie ma user_id).
      const { error } = await supabase.from('support_tickets').insert({
        user_id: anonymous ? null : user.id,
        is_anonymous: anonymous,
        kind: null,
        title: finalTitle,
        description: text,
        status: 'open',
        source_label: sourceLabel.slice(0, 200),
        source_path: sourcePath.slice(0, 300),
      });
      if (error) throw error;
      setSent(true);
    } catch (submitError) {
      setFeedback({ tone: 'danger', text: `Nie wysłano zgłoszenia: ${errorMessage(submitError)}` });
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal title="Zgłoś błąd lub uwagę" onClose={onClose}>
      <p className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300">
        Miejsce zgłoszenia: <span className="font-semibold text-white">{sourceLabel}</span>
      </p>
      {sent ? (
        <div className="space-y-3">
          <Notice tone="success">
            Dziękujemy! Zgłoszenie trafiło do zespołu technicznego{anonymous ? ' jako anonimowe' : ''}.
            {!anonymous && ' Jego status zobaczysz w „Mój profil”.'}
          </Notice>
          <div className="flex justify-end"><button type="button" onClick={onClose} className={buttonClass.secondary}>Zamknij</button></div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Krótki tytuł (opcjonalnie)" className={`w-full ${inputClass}`} aria-label="Tytuł" />
          <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={5000} rows={5} autoFocus
            placeholder="Co jest nie tak albo co warto poprawić? Np. błędna narodowość, zły link, literówka w tytule."
            className={`w-full resize-y ${inputClass}`} aria-label="Opis" />
          <label className="flex items-start gap-2 text-sm text-slate-200">
            <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} className="mt-0.5" />
            <span>
              Wyślij anonimowo
              <span className="block text-xs text-slate-400">
                {anonymous
                  ? 'Twoje konto nie zostanie zapisane przy zgłoszeniu i nie zobaczysz go w „Mój profil”.'
                  : 'Zespół zobaczy, kto wysłał zgłoszenie, i będzie mógł dopytać o szczegóły.'}
              </span>
            </span>
          </label>
          <FeedbackNotice feedback={feedback} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className={buttonClass.ghost}>Anuluj</button>
            <button type="submit" disabled={sending || !description.trim()} className={buttonClass.secondary}>{sending ? 'Wysyłanie...' : 'Wyślij zgłoszenie'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
