import { useCallback, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../hooks/useLoad';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useNow } from '../hooks/useNow';
import { isBannedFor, loadCountries } from '../lib/data';
import {
  loadArtistAppearances, mainStartsByArtist, MAX_MAIN_STARTS, MAX_PRESELECTION_ARTISTS,
  reservationsInEdition, type ArtistOption,
} from '../lib/artists';
import {
  editionName, ENTRY_STATUS_LABELS, errorMessage, formatDateTime, isValidUrl, secondsToTimestamp,
  SELECTION_LABELS, timestampToSeconds,
} from '../lib/format';
import { buttonClass, inputClass } from '../lib/styles';
import { ArtistPicker } from './ArtistPicker';
import { Card, Flag, FeedbackNotice, Loading, Notice, type Feedback } from './ui';
import type { editions, entries, selection_type_enum, song_role_enum } from '../types/database';

type SongDraft = {
  key: string;
  /** id istniejącego wiersza entry_songs (null = nowa piosenka). */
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
  const [entry, setEntry] = useState<entries | null>(null);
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
    const { data: existing } = await supabase.from('entries').select('*').eq('edition_id', edition.id).eq('user_id', user.id).maybeSingle();
    setEntry(existing ?? null);
    if (existing) {
      setSelectionType(existing.selection_type);
      setPreselectionName(existing.preselection_name ?? '');
      const { data: songRows } = await supabase.from('entry_songs').select('*').eq('entry_id', existing.id);
      const rows = songRows ?? [];
      setSavedSongIds(rows.map((song) => song.id));
      const { data: links } = rows.length
        ? await supabase.from('song_artists').select('*').in('song_id', rows.map((song) => song.id))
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
            .filter((link) => link.song_id === song.id)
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
      if (mainSongs.length < 2) return 'Preselekcja wymaga co najmniej dwóch kandydatek.';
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
    const reservations = reservationsInEdition(appearances, edition.id, entry?.id ?? null);
    const names = new Map(songs.flatMap((song) => song.artists.map((artist) => [artist.id, artist.name] as const)));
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
      // Kraj, flaga hosta i czas wysłania ustawia baza (private.guard_entries).
      const entryPatch = {
        selection_type: selectionType,
        status,
        preselection_name: selectionType === 'preselection' ? preselectionName.trim() || null : null,
      };
      let entryId = entry?.id;
      if (entryId) {
        const { error } = await supabase.from('entries').update(entryPatch).eq('id', entryId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('entries')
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
        const { error } = await supabase.from('entry_songs').delete().in('id', removedIds);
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
          const { error } = await supabase.from('entry_songs').update(row).eq('id', songId);
          if (error) throw error;
          const { error: unlinkError } = await supabase.from('song_artists').delete().eq('song_id', songId);
          if (unlinkError) throw unlinkError;
        } else {
          const { data, error } = await supabase.from('entry_songs').insert({ ...row, entry_id: entryId }).select('id').single();
          if (error || !data) throw error ?? new Error('Nie zapisano piosenki.');
          songId = data.id;
        }
        if (song.artists.length) {
          const { error } = await supabase.from('song_artists')
            .insert(song.artists.map((artist, order) => ({ song_id: songId!, artist_id: artist.id, artist_order: order + 1 })));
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
    const { error } = await supabase.from('entries').update({ status: 'withdrawn' }).eq('id', entry.id);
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
      <ArtistPicker value={song.artists} onChange={(artists) => update(song.key, { artists })} disabled={!editable} />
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
      {song.role === 'primary' && selectionType === 'preselection' && (
        <span className="inline-block rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-200">Wybrana jako zwyciężczyni preselekcji</span>
      )}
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
      {locked && <Notice tone={entry?.status === 'accepted' ? 'success' : 'warning'}>Zgłoszenie zostało {entry?.status === 'accepted' ? 'zaakceptowane' : 'odrzucone'} — zmiany są możliwe tylko przez organizatorów.</Notice>}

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
            placeholder={`np. Melodifestivalen (puste = „Preselekcja ${country?.name ?? 'kraju'}”)`} aria-label="Nazwa preselekcji" className={inputClass} />
        </label>
      )}

      {selectionType === 'preselection' && (
        <p className="text-xs text-slate-400">
          Dowolna liczba kandydatek, maksymalnie {MAX_PRESELECTION_ARTISTS} unikalnych artystów
          (obecnie <strong className={candidateArtists.size > MAX_PRESELECTION_ARTISTS ? 'text-rose-300' : 'text-white'}>{candidateArtists.size}</strong>).
          Udział w preselekcji nie wlicza się do limitu {MAX_MAIN_STARTS} startów.
        </p>
      )}

      <div className="space-y-3">
        {mainSongs.map((song, index) => renderSong(
          song,
          selectionType === 'internal' ? 'Piosenka główna' : `Kandydatka #${index + 1}`,
          { removable: selectionType === 'preselection' && mainSongs.length > 2 },
        ))}
        {editable && selectionType === 'preselection' && (
          <button type="button" onClick={() => setSongs((items) => [...items.filter(isMain), newSong('preselection_candidate'), ...items.filter((item) => !isMain(item))])}
            className={buttonClass.ghost}><Plus className="h-4 w-4" /> Dodaj kandydatkę</button>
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
          {entry && entry.status !== 'withdrawn' && (
            <button type="button" disabled={saving} onClick={() => void withdraw()} className={buttonClass.danger}>Wycofaj zgłoszenie</button>
          )}
        </div>
      )}
    </Card>
  );
}
