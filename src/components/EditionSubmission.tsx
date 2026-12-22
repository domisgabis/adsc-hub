import { useCallback, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { isBannedFor, loadCountries } from '../lib/data';
import {
  loadArtistAppearances, loadReservations, mainStartsByArtist, MAX_MAIN_STARTS, MAX_PRESELECTION_ARTISTS,
  type ArtistOption,
} from '../lib/artists';
import { buildSubmissionViews, type SubmissionView } from '../lib/submissions';
import { computePreselectionStandings, defaultPreselectionPoints, parsePointsScale } from '../lib/preselection';
import { ArtistLinks } from './links';
import {
  editionName, ENTRY_STATUS_LABELS, errorMessage, formatDateTime, fromLocalInputValue, isValidUrl, secondsToTimestamp,
  SELECTION_LABELS, timestampToSeconds, toLocalInputValue,
} from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';
import { ArtistPicker } from './ArtistPicker';
import { Card, Flag, FeedbackNotice, Loading, Notice, type Feedback } from './ui';
import type { editions, preselection_mode_enum, preselection_votes, selection_type_enum, song_role_enum, submissions } from '../types/database';

type SongDraft = {
  key: string;
  /** id istniejącego wiersza submission_songs (null = nowa piosenka). */
  id: number | null;
  title: string;
  youtube_url: string;
  spotify_url: string;
  timestamp: string;
  role: song_role_enum;
  artists: ArtistOption[];
};

const newSong = (role: song_role_enum): SongDraft => ({
  key: crypto.randomUUID(),
  id: null,
  title: '',
  youtube_url: '',
  spotify_url: '',
  timestamp: '',
  role,
  artists: [],
});

const isMain = (song: SongDraft) => song.role !== 'backup';

export function EditionSubmission({ edition }: { edition: editions }) {
  const { user, profile, country } = useAuthAndProfile();
  const [entry, setEntry] = useState<submissions | null>(null);
  /** Pełny widok zgłoszenia (do prowadzenia preselekcji) i zgłoszenie zwycięzcy. */
  const [view, setView] = useState<SubmissionView | null>(null);
  const [winnerSubmission, setWinnerSubmission] = useState<SubmissionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectionType, setSelectionType] = useState<selection_type_enum>('internal');
  const [preselectionName, setPreselectionName] = useState('');
  const [songs, setSongs] = useState<SongDraft[]>([newSong('primary')]);
  /** id piosenek zapisanych w bazie przy ostatnim wczytaniu (do wykrycia usuniętych). */
  const [savedSongIds, setSavedSongIds] = useState<number[]>([]);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);
  const now = useNow(30000);

  const load = useCallback(async () => {
    if (!user) return;
    const { data: mine } = await supabase.from('submissions').select('*').eq('edition_id', edition.id).eq('user_id', user.id);
    const existing = (mine ?? []).find((item) => item.kind !== 'preselection_winner') ?? null;
    const winner = existing ? (mine ?? []).find((item) => item.parent_submission_id === existing.id) ?? null : null;
    setEntry(existing);
    const views = await buildSubmissionViews([existing, winner].filter((item): item is submissions => item != null));
    setView(views.find((item) => item.id === existing?.id) ?? null);
    setWinnerSubmission(views.find((item) => item.id === winner?.id) ?? null);
    if (existing) {
      setSelectionType(existing.kind === 'preselection' ? 'preselection' : 'internal');
      setPreselectionName(existing.preselection_name ?? '');
      const { data: songRows } = await supabase.from('submission_songs').select('*').eq('submission_id', existing.id);
      const rows = songRows ?? [];
      setSavedSongIds(rows.map((song) => song.id));
      const { data: links } = rows.length
        ? await supabase.from('submission_song_artists').select('*').in('submission_song_id', rows.map((song) => song.id))
        : { data: [] };
      const artistIds = Array.from(new Set((links ?? []).map((link) => link.artist_id)));
      const { data: artistRows } = artistIds.length
        ? await supabase.from('artists').select('id,canonical_name').in('id', artistIds)
        : { data: [] as Array<{ id: string; canonical_name: string }> };
      const names = new Map((artistRows ?? []).map((artist) => [artist.id, artist.canonical_name]));
      const order = (role: song_role_enum) => (role === 'primary' ? 0 : role === 'preselection_candidate' ? 1 : 2);
      const drafts = rows
        .sort((a, b) => order(a.song_role) - order(b.song_role) || (a.backup_priority ?? 0) - (b.backup_priority ?? 0))
        .map((song) => ({
          key: String(song.id),
          id: song.id,
          title: song.title,
          youtube_url: song.youtube_url,
          spotify_url: song.spotify_url ?? '',
          timestamp: secondsToTimestamp(song.recap_timestamp_sec),
          role: song.song_role,
          artists: (links ?? [])
            .filter((link) => link.submission_song_id === song.id)
            .sort((a, b) => a.artist_order - b.artist_order)
            .map((link) => ({ id: link.artist_id, name: names.get(link.artist_id) ?? '?' })),
        }));
      if (drafts.length) setSongs(drafts);
    }
    setLoading(false);
  }, [edition.id, user]);

  useLoad(load);

  if (loading) return <Loading label="Wczytywanie zgłoszenia..." />;

  const banned = isBannedFor(profile, edition.edition_number);
  const locked = entry?.status === 'accepted' || entry?.status === 'rejected';
  const windowOpen = (!edition.submissions_opens_at || now >= new Date(edition.submissions_opens_at).getTime())
    && (!edition.submissions_closes_at || now <= new Date(edition.submissions_closes_at).getTime());
  const editable = edition.status === 'submissions_open' && windowOpen && !banned && !locked && Boolean(profile?.country_id);
  const mainSongs = songs.filter(isMain);
  const backups = songs.filter((song) => !isMain(song));
  const candidateArtists = new Set(mainSongs.flatMap((song) => song.artists.map((artist) => artist.id)));

  const update = (key: string, patch: Partial<SongDraft>) =>
    setSongs((items) => items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const remove = (key: string) => setSongs((items) => items.filter((item) => item.key !== key));
  const moveBackup = (key: string, direction: -1 | 1) => setSongs((items) => {
    const main = items.filter(isMain);
    const list = items.filter((item) => !isMain(item));
    const index = list.findIndex((item) => item.key === key);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return items;
    [list[index], list[target]] = [list[target], list[index]];
    return [...main, ...list];
  });

  function switchMode(mode: selection_type_enum) {
    if (mode === selectionType) return;
    setSelectionType(mode);
    setSongs((items) => {
      const main = items.filter(isMain);
      const rest = items.filter((item) => !isMain(item));
      if (mode === 'internal') {
        const first = main[0] ?? newSong('primary');
        return [{ ...first, role: 'primary' }, ...rest];
      }
      const candidates: SongDraft[] = main.map((song) => ({ ...song, role: song.role === 'primary' ? 'preselection_candidate' : song.role }));
      while (candidates.length < 2) candidates.push(newSong('preselection_candidate'));
      return [...candidates, ...rest];
    });
  }

  async function validate(): Promise<string | null> {
    if (!profile?.country_id) return 'Twój profil nie ma przypisanego kraju.';
    if (selectionType === 'internal' && mainSongs.length !== 1) return 'Wybór wewnętrzny wymaga dokładnie jednej piosenki głównej.';
    if (selectionType === 'preselection') {
      if (mainSongs.length < 2) return 'Preselekcje wymagają co najmniej dwóch kandydatów.';
      if (candidateArtists.size > MAX_PRESELECTION_ARTISTS) return `W preselekcji może wystąpić maksymalnie ${MAX_PRESELECTION_ARTISTS} unikalnych artystów (obecnie ${candidateArtists.size}).`;
    }
    for (const [index, song] of songs.entries()) {
      const label = song.title.trim() || `piosenka #${index + 1}`;
      if (!song.title.trim()) return `Uzupełnij tytuł (piosenka #${index + 1}).`;
      if (!song.artists.length) return `Dodaj co najmniej jednego artystę: ${label}.`;
      if (!isValidUrl(song.youtube_url.trim())) return `Podaj poprawny link YouTube: ${label}.`;
      if (song.spotify_url.trim() && !isValidUrl(song.spotify_url.trim())) return `Podaj poprawny link Spotify: ${label}.`;
      if (timestampToSeconds(song.timestamp) === null) return `Timestamp recapu musi mieć format M:SS (np. 1:45): ${label}.`;
    }
    const artistIds = Array.from(new Set(songs.flatMap((song) => song.artists.map((artist) => artist.id))));
    const appearances = await loadArtistAppearances(artistIds);
    const starts = mainStartsByArtist(appearances, edition.id);
    const reservations = await loadReservations(artistIds, edition.id, entry ? [entry.id] : []);
    const names = new Map(songs.flatMap((song) => song.artists.map((artist) => [artist.id, artist.name] as const)));
    const { data: escRows } = await supabase.from('artists').select('id').in('id', artistIds).eq('is_esc_artist', true);
    const escArtist = escRows?.[0];
    if (escArtist) return `${names.get(escArtist.id)} wystąpił(a) na Eurowizji — artyści eurowizyjni nie mogą startować w ADSC.`;
    for (const artistId of artistIds) {
      const count = starts.get(artistId)?.size ?? 0;
      if (count >= MAX_MAIN_STARTS) return `${names.get(artistId)} wystąpił(a) już w ${count} głównych edycjach (limit ${MAX_MAIN_STARTS}).`;
    }
    const reservedIds = artistIds.filter((artistId) => reservations.has(artistId));
    if (reservedIds.length) {
      const countryMap = await loadCountries(reservedIds.map((artistId) => reservations.get(artistId)!));
      const first = reservedIds[0];
      const holder = countryMap.get(reservations.get(first)!)?.name ?? 'inny kraj';
      return `${names.get(first)} jest już zarezerwowany(-a) w tej edycji przez: ${holder}. Wybierz innego artystę lub przesuń tę piosenkę do zapasowych.`;
    }
    return null;
  }

  async function save(status: 'draft' | 'submitted') {
    if (!user || !profile?.country_id) return;
    setFeedback(null);
    setSaving(true);
    try {
      if (status === 'submitted') {
        const problem = await validate();
        if (problem) {
          setFeedback({ tone: 'danger', text: problem });
          return;
        }
      }
      // Kraj i czas wysłania ustawia baza (private.guard_submissions).
      const entryPatch = {
        kind: selectionType,
        status,
        preselection_name: selectionType === 'preselection' ? preselectionName.trim() || null : null,
      };
      let entryId = entry?.id;
      if (entryId) {
        const { error } = await supabase.from('submissions').update(entryPatch).eq('id', entryId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('submissions')
          .insert({ ...entryPatch, edition_id: edition.id, user_id: user.id, country_id: profile.country_id })
          .select('*').single();
        if (error || !data) throw error ?? new Error('Nie udało się utworzyć zgłoszenia.');
        entryId = data.id;
      }

      // Zapis różnicowy: istniejące piosenki są aktualizowane, a nie usuwane i
      // wstawiane od nowa — inaczej przepadałyby głosy oddane w preselekcji.
      const ordered = [...mainSongs, ...backups].filter((song) => status === 'submitted' || song.title.trim());
      const keptIds = new Set(ordered.map((song) => song.id).filter((id): id is number => id != null));
      const removedIds = savedSongIds.filter((id) => !keptIds.has(id));
      if (removedIds.length) {
        const { error } = await supabase.from('submission_songs').delete().in('id', removedIds);
        if (error) throw error;
      }

      let backupIndex = 0;
      for (const song of ordered) {
        const row = {
          title: song.title.trim(),
          youtube_url: song.youtube_url.trim(),
          spotify_url: song.spotify_url.trim() || null,
          recap_timestamp_sec: timestampToSeconds(song.timestamp),
          song_role: song.role,
          backup_priority: song.role === 'backup' ? (backupIndex += 1) : null,
        };
        let songId = song.id;
        if (songId != null) {
          const { error } = await supabase.from('submission_songs').update(row).eq('id', songId);
          if (error) throw error;
          const { error: unlinkError } = await supabase.from('submission_song_artists').delete().eq('submission_song_id', songId);
          if (unlinkError) throw unlinkError;
        } else {
          const { data, error } = await supabase.from('submission_songs').insert({ ...row, submission_id: entryId }).select('id').single();
          if (error || !data) throw error ?? new Error('Nie zapisano piosenki.');
          songId = data.id;
        }
        if (song.artists.length) {
          const { error } = await supabase.from('submission_song_artists')
            .insert(song.artists.map((artist, order) => ({ submission_song_id: songId!, artist_id: artist.id, artist_order: order + 1 })));
          if (error) throw error;
        }
      }
      setFeedback({
        tone: 'success',
        text: status === 'submitted' ? 'Zgłoszenie wysłane do weryfikacji.' : 'Szkic zapisany — pamiętaj, aby wysłać zgłoszenie przed terminem.',
      });
      await load();
    } catch (saveError) {
      setFeedback({ tone: 'danger', text: `Zapis nie powiódł się: ${errorMessage(saveError)}` });
    } finally {
      setSaving(false);
    }
  }

  async function withdraw() {
    if (!entry || !window.confirm('Wycofać zgłoszenie? Zarezerwowani artyści zostaną zwolnieni.')) return;
    const { error } = await supabase.from('submissions').update({ status: 'withdrawn' }).eq('id', entry.id);
    if (error) setFeedback({ tone: 'danger', text: error.message });
    else {
      setEntry({ ...entry, status: 'withdrawn' });
      setFeedback({ tone: 'info', text: 'Zgłoszenie zostało wycofane.' });
    }
  }

  const renderSong = (song: SongDraft, label: string, options: { removable: boolean; backupIndex?: number }) => (
    <div key={song.key} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">{label}</span>
        {editable && (
          <div className="flex gap-1">
            {options.backupIndex != null && backups.length > 1 && (
              <>
                <button type="button" onClick={() => moveBackup(song.key, -1)} className={buttonClass.ghost} aria-label="Wyższy priorytet"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => moveBackup(song.key, 1)} className={buttonClass.ghost} aria-label="Niższy priorytet"><ArrowDown className="h-3.5 w-3.5" /></button>
              </>
            )}
            {options.removable && (
              <button type="button" onClick={() => remove(song.key)} className={buttonClass.danger} aria-label="Usuń piosenkę"><Trash2 className="h-3.5 w-3.5" /></button>
            )}
          </div>
        )}
      </div>
      <ArtistPicker value={song.artists} onChange={(artists) => update(song.key, { artists })} disabled={!editable} blockEsc />
      <div className="grid gap-2 md:grid-cols-[1fr_1.4fr_110px]">
        <input value={song.title} disabled={!editable} onChange={(event) => update(song.key, { title: event.target.value })}
          placeholder="Tytuł" aria-label="Tytuł" className={inputClass} />
        <input value={song.youtube_url} disabled={!editable} onChange={(event) => update(song.key, { youtube_url: event.target.value })}
          placeholder="https://www.youtube.com/watch?v=..." aria-label="Link YouTube" className={inputClass} />
        <input value={song.timestamp} disabled={!editable} onChange={(event) => update(song.key, { timestamp: event.target.value })}
          placeholder="Recap M:SS" aria-label="Timestamp recapu (M:SS)" inputMode="numeric"
          className={`${inputClass} ${song.timestamp && timestampToSeconds(song.timestamp) === null ? 'border-rose-500/60' : ''}`} />
      </div>
      <input value={song.spotify_url} disabled={!editable} onChange={(event) => update(song.key, { spotify_url: event.target.value })}
        placeholder="Link Spotify (opcjonalnie) — https://open.spotify.com/track/..." aria-label="Link Spotify" className={inputClass} />
    </div>
  );

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">Zgłoszenie do {editionName(edition.edition_number)}</h2>
          <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <Flag country={country} className="h-4 w-6" /> {country?.name ?? 'Brak kraju'}
            {edition.submissions_closes_at && <> • termin: {formatDateTime(edition.submissions_closes_at)}</>}
          </p>
        </div>
        {entry && (
          <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs font-bold text-slate-200">
            Status: {ENTRY_STATUS_LABELS[entry.status]}
          </span>
        )}
      </div>

      {banned && <Notice tone="danger">Ban DSQ obejmuje tę edycję. {profile?.ban_reason ?? ''}</Notice>}
      {(edition.status !== 'submissions_open' || !windowOpen) && !banned && <Notice tone="info">Przyjmowanie zgłoszeń jest zamknięte — poniżej widzisz zapisane zgłoszenie.</Notice>}
      {locked && (
        <Notice tone={entry?.status === 'accepted' ? 'success' : 'warning'}>
          {entry?.status === 'rejected'
            ? 'Zgłoszenie zostało odrzucone — zmiany są możliwe tylko przez organizatorów.'
            : entry?.kind === 'preselection'
              ? 'Zgoda na preselekcje! Przeprowadź je poniżej, a po ich zamknięciu zgłoś zwycięzcę — dopiero zaakceptowany zwycięzca staje się entry w konkursie.'
              : 'Zgłoszenie zaakceptowane — Twoja piosenka jest oficjalnie w konkursie.'}
        </Notice>
      )}

      {view && view.kind === 'preselection' && view.status === 'accepted' && (
        <PreselectionOrganizer submission={view} winner={winnerSubmission} edition={edition} onChanged={load} />
      )}

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tryb wyboru">
        {(['internal', 'preselection'] as const).map((mode) => (
          <button key={mode} type="button" disabled={!editable} onClick={() => switchMode(mode)} role="radio" aria-checked={selectionType === mode}
            className={`rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-60 ${selectionType === mode ? 'border-cyan-400/35 bg-cyan-500/15 text-cyan-100' : 'border-white/10 text-slate-300'}`}>
            {SELECTION_LABELS[mode]}
          </button>
        ))}
      </div>

      {selectionType === 'preselection' && (
        <label className="block space-y-1">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Nazwa preselekcji</span>
          <input value={preselectionName} disabled={!editable} onChange={(event) => setPreselectionName(event.target.value)}
            placeholder={`np. Melodifestivalen (puste = „Preselekcje — ${country?.name ?? 'kraj'}”)`} aria-label="Nazwa preselekcji" className={inputClass} />
        </label>
      )}

      {selectionType === 'preselection' && (
        <p className="text-xs text-slate-400">
          Dowolna liczba kandydatów, maksymalnie {MAX_PRESELECTION_ARTISTS} unikalnych artystów
          (obecnie <strong className={candidateArtists.size > MAX_PRESELECTION_ARTISTS ? 'text-rose-300' : 'text-white'}>{candidateArtists.size}</strong>).
          Udział w preselekcji nie wlicza się do limitu {MAX_MAIN_STARTS} startów.
        </p>
      )}

      <div className="space-y-3">
        {mainSongs.map((song, index) => renderSong(
          song,
          selectionType === 'internal' ? 'Piosenka główna' : `Kandydat #${index + 1}`,
          { removable: selectionType === 'preselection' && mainSongs.length > 2 },
        ))}
        {editable && selectionType === 'preselection' && (
          <button type="button" onClick={() => setSongs((items) => [...items.filter(isMain), newSong('preselection_candidate'), ...items.filter((item) => !isMain(item))])}
            className={buttonClass.ghost}><Plus className="h-4 w-4" /> Dodaj kandydata</button>
        )}
      </div>

      <div className="space-y-3 border-t border-white/10 pt-4">
        <div>
          <h3 className="text-sm font-bold text-white">Piosenki zapasowe</h3>
          <p className="text-xs text-slate-400">Użyte w kolejności priorytetu, jeśli wybrany artysta zostanie zarezerwowany przez inny kraj.</p>
        </div>
        {backups.map((song, index) => renderSong(song, `Zapasowa — priorytet ${index + 1}`, { removable: true, backupIndex: index }))}
        {editable && (
          <button type="button" onClick={() => setSongs((items) => [...items, newSong('backup')])} className={buttonClass.ghost}>
            <Plus className="h-4 w-4" /> Dodaj piosenkę zapasową
          </button>
        )}
      </div>

      <FeedbackNotice feedback={feedback} />

      {editable && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={saving} onClick={() => void save('submitted')} className={buttonClass.primary}>
            {saving ? 'Zapisywanie...' : entry?.status === 'submitted' ? 'Zaktualizuj zgłoszenie' : 'Wyślij zgłoszenie'}
          </button>
          <button type="button" disabled={saving} onClick={() => void save('draft')} className={buttonClass.ghost}>Zapisz szkic</button>
          {entry && entry.status !== 'withdrawn' && entry.status !== 'draft' && (
            <button type="button" disabled={saving} onClick={() => void withdraw()} className={buttonClass.danger}>Wycofaj zgłoszenie</button>
          )}
        </div>
      )}
    </Card>
  );
}

/**
 * Prowadzenie zaakceptowanych preselekcji przez uczestnika: wybór sposobu
 * (hub / zewnętrzna), wyniki, zamknięcie i zgłoszenie zwycięzcy.
 */
function PreselectionOrganizer({ submission, winner, edition, onChanged }: {
  submission: SubmissionView;
  winner: SubmissionView | null;
  edition: editions;
  onChanged: () => Promise<void>;
}) {
  const [votes, setVotes] = useState<preselection_votes[]>([]);
  const [results, setResults] = useState<Record<number, { place: string; points: string }>>({});
  const [tieWinner, setTieWinner] = useState<number | null>(null);
  /** Edytowany termin; null = pokazuj zapisany (np. domyślny ustawiony przy wyborze sposobu). */
  const [deadlineDraft, setDeadline] = useState<string | null>(null);
  const deadline = deadlineDraft ?? toLocalInputValue(submission.preselection_voting_closes_at);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [busy, setBusy] = useState(false);
  const closed = Boolean(submission.preselection_closed_at);
  const mode = submission.preselection_mode;
  const winnerSong = submission.candidates.find((song) => song.preselection_place === 1) ?? null;
  const stageOpen = edition.status === 'submissions_open' || edition.status === 'submissions_review';

  const loadVotes = useCallback(async () => {
    if (mode !== 'hub') return setVotes([]);
    const { data } = await supabase.from('preselection_votes').select('*').eq('submission_id', submission.id);
    setVotes(data ?? []);
  }, [mode, submission.id]);

  useLoad(loadVotes);

  const standings = useMemo(() => computePreselectionStandings(submission, votes, new Map()), [submission, votes]);
  const tally = (songId: number) => standings.rows.find((row) => row.song.id === songId)?.total ?? 0;
  const leaders = standings.leaders;
  const voterCount = standings.voters.length;
  const savedScale = submission.preselection_points ?? defaultPreselectionPoints(submission.candidates.length);
  /** Edytowana skala; null = pokazuj zapisaną (albo domyślną). */
  const [scaleDraft, setScaleDraft] = useState<string | null>(null);
  const scaleText = scaleDraft ?? savedScale.join(', ');
  const parsedScale = parsePointsScale(scaleText);

  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, success: string): Promise<boolean> {
    setBusy(true);
    setFeedback(null);
    const { error } = await action();
    setBusy(false);
    if (error) {
      setFeedback({ tone: 'danger', text: error.message });
      return false;
    }
    setFeedback({ tone: 'success', text: success });
    await onChanged();
    return true;
  }

  const chooseMode = (next: preselection_mode_enum) => {
    if (next === mode) return;
    if (mode === 'hub' && votes.length && !window.confirm('Zmiana na preselekcję zewnętrzną usunie oddane głosy. Kontynuować?')) return;
    if (next === 'hub' && !parsedScale) return setFeedback({ tone: 'warning', text: 'Popraw skalę punktów.' });
    void run(() => supabase.rpc('set_preselection_mode', { p_submission_id: submission.id, p_mode: next, p_points: next === 'hub' ? parsedScale ?? undefined : undefined }),
      next === 'hub' ? 'Głosowanie w hubie otwarte — każdy chętny może głosować w zakładce „Preselekcje”.' : 'Wybrano preselekcję zewnętrzną — wpisz wyniki i zamknij preselekcję.');
  };

  function saveScale() {
    if (!parsedScale) return setFeedback({ tone: 'warning', text: 'Skala to od 1 do 50 nieujemnych liczb całkowitych, np. „3, 2, 1”.' });
    void run(() => supabase.rpc('set_preselection_mode', { p_submission_id: submission.id, p_mode: 'hub', p_points: parsedScale }),
      'Skala punktów zapisana.').then((ok) => { if (ok) setScaleDraft(null); });
  }

  function closeHub() {
    if (leaders.length > 1 && !tieWinner) return setFeedback({ tone: 'warning', text: 'Remis na 1. miejscu — wskaż zwycięzcę.' });
    if (!window.confirm('Zamknąć preselekcję? Głosowanie się zakończy, a wyniki staną się publiczne.')) return;
    void run(() => supabase.rpc('close_preselection', { p_submission_id: submission.id, p_winner: leaders.length > 1 ? tieWinner ?? undefined : undefined }),
      'Preselekcje zamknięte. Teraz zgłoś ich zwycięzcę.');
  }

  function closeExternal() {
    const rows = submission.candidates.map((song) => ({
      id: song.id,
      place: Number(results[song.id]?.place),
      points: results[song.id]?.points?.trim() ? Number(results[song.id].points.replace(',', '.')) : null,
    }));
    if (rows.some((row) => !Number.isInteger(row.place) || row.place < 1)) return setFeedback({ tone: 'warning', text: 'Podaj miejsce każdego kandydata.' });
    if (rows.some((row) => row.points != null && Number.isNaN(row.points))) return setFeedback({ tone: 'warning', text: 'Punkty muszą być liczbą.' });
    if (rows.filter((row) => row.place === 1).length !== 1) return setFeedback({ tone: 'warning', text: 'Dokładnie jeden kandydat musi zająć 1. miejsce.' });
    if (!window.confirm('Zapisać wyniki i zamknąć preselekcję? Wyników nie będzie można zmienić.')) return;
    void run(() => supabase.rpc('close_preselection', { p_submission_id: submission.id, p_results: rows }), 'Preselekcje zamknięte. Teraz zgłoś ich zwycięzcę.');
  }

  function saveDeadline() {
    const iso = fromLocalInputValue(deadline);
    if (!iso) return setFeedback({ tone: 'warning', text: 'Podaj termin preselekcji.' });
    void run(() => supabase.rpc('set_preselection_deadline', { p_submission_id: submission.id, p_closes_at: iso }),
      mode === 'hub' ? 'Termin głosowania zapisany.' : 'Termin wyników zapisany.').then((ok) => { if (ok) setDeadline(null); });
  }

  const submitWinner = () => void run(() => supabase.rpc('submit_preselection_winner', { p_parent_id: submission.id }),
    'Zwycięzca zgłoszony — czeka na akceptację organizatorów.');

  async function withdrawWinner() {
    if (!winner || !window.confirm('Wycofać zgłoszenie zwycięzcy?')) return;
    await run(() => supabase.from('submissions').update({ status: 'withdrawn' }).eq('id', winner.id), 'Zgłoszenie zwycięzcy wycofane.');
  }

  return (
    <div className="space-y-3 rounded-xl border border-violet-400/25 bg-violet-500/5 p-4">
      <h3 className="font-bold text-white">Twoje preselekcje{submission.preselection_name ? ` — ${submission.preselection_name}` : ''}</h3>

      {!closed && (
        <div className="space-y-2">
          <p className="text-xs text-slate-400">Jak chcesz je przeprowadzić?</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sposób przeprowadzenia preselekcji">
            {([['hub', 'Głosowanie w hubie'], ['external', 'Poza hubem']] as const).map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={mode === value} disabled={busy} onClick={() => chooseMode(value)}
                className={`rounded-xl border px-3 py-2 text-xs font-bold ${mode === value ? 'border-violet-400/40 bg-violet-500/20 text-violet-100' : 'border-white/10 text-slate-300'}`}>
                {label}
              </button>
            ))}
          </div>
          {(mode === 'hub' || !mode) && (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <label className="space-y-1 text-xs text-slate-400">
                <span className="block">Skala punktów (za 1., 2., 3. … miejsce)</span>
                <input value={scaleText} onChange={(event) => setScaleDraft(event.target.value)} disabled={voterCount > 0}
                  placeholder="np. 3, 2, 1" className={`${inputClass} w-56 py-1.5 ${parsedScale ? '' : 'border-rose-400/50'}`} />
              </label>
              {mode === 'hub' && (
                <button type="button" disabled={busy || voterCount > 0 || !parsedScale || parsedScale.join(',') === (submission.preselection_points ?? []).join(',')} onClick={saveScale} className={buttonClass.secondary}>
                  Zapisz skalę
                </button>
              )}
              <span className="pb-2 text-xs text-slate-500">
                {voterCount > 0 ? 'Skali nie można zmienić po oddaniu pierwszego głosu.' : 'Kandydaci poza skalą dostają 0 pkt.'}
              </span>
            </div>
          )}
          {mode === 'hub' && <p className="text-xs text-slate-400">Każdy chętny układa w zakładce „Preselekcje” ranking kandydatów i oddaje z niego głos według tej skali (także Ty). Ty widzisz wyniki na bieżąco — głosujących: {voterCount}.</p>}
          {mode === 'external' && <p className="text-xs text-slate-400">Przeprowadź preselekcje poza hubem i wpisz tutaj ich wyniki.</p>}
          {mode && (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <label className="space-y-1 text-xs text-slate-400">
                <span className="block">{mode === 'hub' ? 'Głosowanie trwa do' : 'Wyniki podasz do'}</span>
                <input type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} className={`${inputClass} py-1.5`} />
              </label>
              <button type="button" disabled={busy || !deadline || fromLocalInputValue(deadline) === submission.preselection_voting_closes_at} onClick={saveDeadline} className={buttonClass.secondary}>
                Zapisz termin
              </button>
              <span className="pb-2 text-xs text-slate-500">
                {submission.preselection_voting_closes_at
                  ? `Obecnie: ${formatDateTime(submission.preselection_voting_closes_at)}. Termin widzą wszyscy w zakładce „Preselekcje”${mode === 'hub' ? '; po nim nie można już głosować' : ''}.`
                  : 'Termin nie jest ustawiony.'}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        {submission.candidates.map((song) => (
          <div key={song.id} className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${closed && song.preselection_place === 1 ? 'border border-emerald-400/30 bg-emerald-500/10' : 'bg-white/[0.04]'}`}>
            {closed && <span className="w-6 text-right font-bold text-slate-400">{song.preselection_place}.</span>}
            <span className="min-w-0 flex-1 truncate"><span className="font-semibold text-white">{song.title}</span> <span className="text-slate-400">— <ArtistLinks artists={song.artists} fallback="?" /></span></span>
            {closed ? (
              <>
                {song.preselection_points != null && <span className="font-bold text-cyan-100">{song.preselection_points} pkt</span>}
                {song.preselection_place === 1 && <Trophy className="h-4 w-4 text-amber-300" aria-label="Zwycięzca" />}
              </>
            ) : mode === 'hub' ? (
              <>
                <span className="font-bold text-cyan-100">{tally(song.id)} pkt</span>
                {leaders.length > 1 && leaders.some((item) => item.id === song.id) && (
                  <label className="flex items-center gap-1 text-xs text-amber-200">
                    <input type="radio" name={`tie-${submission.id}`} checked={tieWinner === song.id} onChange={() => setTieWinner(song.id)} /> zwycięzca remisu
                  </label>
                )}
              </>
            ) : mode === 'external' ? (
              <>
                <input type="number" min="1" placeholder="Miejsce" aria-label={`Miejsce: ${song.title}`} value={results[song.id]?.place ?? ''}
                  onChange={(event) => setResults({ ...results, [song.id]: { place: event.target.value, points: results[song.id]?.points ?? '' } })}
                  className={`w-24 ${inputClass} py-1 text-xs`} />
                <input inputMode="decimal" placeholder="Punkty (opc.)" aria-label={`Punkty: ${song.title}`} value={results[song.id]?.points ?? ''}
                  onChange={(event) => setResults({ ...results, [song.id]: { place: results[song.id]?.place ?? '', points: event.target.value } })}
                  className={`w-28 ${inputClass} py-1 text-xs`} />
              </>
            ) : null}
          </div>
        ))}
      </div>

      <FeedbackNotice feedback={feedback} />

      {!closed && mode === 'hub' && (
        <button type="button" disabled={busy} onClick={closeHub} className={buttonClass.accent}>Zamknij preselekcję i ogłoś zwycięzcę</button>
      )}
      {!closed && mode === 'external' && (
        <button type="button" disabled={busy} onClick={closeExternal} className={buttonClass.accent}>Zapisz wyniki i zamknij preselekcję</button>
      )}

      {closed && winnerSong && (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          {!winner || winner.status === 'rejected' || winner.status === 'withdrawn' ? (
            <>
              {winner?.status === 'rejected' && <span className="text-xs text-rose-300">Poprzednie zgłoszenie zwycięzcy zostało odrzucone.</span>}
              <button type="button" disabled={busy || !stageOpen} onClick={submitWinner} className={buttonClass.primary}>Zgłoś zwycięzcę preselekcji</button>
              {!stageOpen && <span className="text-xs text-slate-400">Etap zgłoszeń w tej edycji już się zakończył.</span>}
            </>
          ) : (
            <>
              <span className="text-sm text-slate-200">
                Zgłoszenie zwycięzcy „{winnerSong.title}”: <strong className={winner.status === 'accepted' ? 'text-emerald-200' : 'text-amber-200'}>{ENTRY_STATUS_LABELS[winner.status]}</strong>
                {winner.status === 'accepted' && ' — piosenka jest oficjalnie w konkursie.'}
              </span>
              {winner.status === 'submitted' && <button type="button" disabled={busy} onClick={() => void withdrawWinner()} className={buttonClass.danger}>Wycofaj</button>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
