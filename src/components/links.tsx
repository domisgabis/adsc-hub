import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { can } from '../lib/permissions';
import type { ArtistRef } from '../lib/data';
import type { countries } from '../types/database';
import { Flag } from './ui';

/**
 * Przycisk „Edytuj w bazie” na stronach szczegółów — otwiera ten rekord w edytorze bazy.
 * Widoczny tylko dla ról, które mają dostęp do „Edytuj bazę”.
 */
export function EditInDatabaseLink({ kind, id }: { kind: 'artist' | 'song'; id: number }) {
  const { profile } = useAuthAndProfile();
  if (!can.moderateDatabase(profile?.role)) return null;
  const params = new URLSearchParams({ tab: kind === 'artist' ? 'artists' : 'songs', [kind]: String(id) });
  return (
    <Link to={`/management/database?${params}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/30 bg-violet-500/10 px-2.5 py-1.5 text-xs font-bold text-violet-100 transition hover:border-violet-400/60 hover:bg-violet-500/20">
      <Pencil className="h-3.5 w-3.5" /> Edytuj w bazie
    </Link>
  );
}

const linkClass = 'hover:text-cyan-200 hover:underline decoration-cyan-400/50 underline-offset-2';

/**
 * Adres strony uczestnika. Jeden kraj = jeden uczestnik, więc to strona kraju;
 * gdy znamy tylko konto, /users/:id przekierowuje na jego kraj.
 */
function participantPath(userId: string | null | undefined, countryId: number | null | undefined): string | null {
  if (countryId != null) return `/countries/${countryId}`;
  if (userId) return `/users/${userId}`;
  return null;
}

/** Link do strony uczestnika (kraj + nick). */
export function ParticipantLink({ userId, countryId, children, className = '' }: {
  userId: string | null | undefined;
  countryId: number | null | undefined;
  children: ReactNode;
  className?: string;
}) {
  const path = participantPath(userId, countryId);
  if (!path) return <span className={className}>{children}</span>;
  return <Link to={path} className={`${linkClass} ${className}`}>{children}</Link>;
}

/** Flaga, nazwa kraju i (opcjonalnie) nick — całość klikalna. */
export function ParticipantBadge({ userId, country, countryId, displayName, flagClass = 'h-4 w-6', className = '', showNick = true }: {
  userId: string | null | undefined;
  country: Pick<countries, 'flag_url' | 'code' | 'name'> | null | undefined;
  countryId: number | null | undefined;
  displayName?: string | null;
  flagClass?: string;
  className?: string;
  showNick?: boolean;
}) {
  return (
    <ParticipantLink userId={userId} countryId={countryId} className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      <Flag country={country} className={flagClass} />
      <span className="truncate">
        {country?.name ?? 'Brak kraju'}
        {showNick && displayName && <span className="font-normal text-slate-400"> ({displayName})</span>}
      </span>
    </ParticipantLink>
  );
}

/**
 * `inRow` — link w przeciąganym wierszu (ranking): nie przejmuje przeciągania
 * i otwiera się w nowej karcie, żeby nie zgubić niezapisanej kolejności.
 */
function rowLinkProps(inRow: boolean | undefined) {
  return inRow ? { draggable: false, target: '_blank', rel: 'noopener', title: 'Otwiera się w nowej karcie' } : {};
}

export function SongLink({ songId, children, className = '', inRow }: { songId: number; children: ReactNode; className?: string; inRow?: boolean }) {
  return <Link to={`/songs/${songId}`} {...rowLinkProps(inRow)} className={`${linkClass} ${className}`}>{children}</Link>;
}

export function ArtistLink({ artistId, children, className = '', inRow }: { artistId: number; children: ReactNode; className?: string; inRow?: boolean }) {
  return <Link to={`/artists/${artistId}`} {...rowLinkProps(inRow)} className={`${linkClass} ${className}`}>{children}</Link>;
}

/** Artyści połączeni „&”, każdy jako osobny link. */
export function ArtistLinks({ artists, fallback = '', className = '', flags = true, inRow }: { artists: ArtistRef[]; fallback?: string; className?: string; flags?: boolean; inRow?: boolean }) {
  if (!artists.length) return <span className={className}>{fallback}</span>;
  return (
    <span className={className}>
      {artists.map((artist, index) => (
        <Fragment key={artist.id}>
          {index > 0 && ' & '}
          {flags && artist.country && <Flag country={artist.country} className="mr-1 inline-block h-[0.7em] w-[1em] align-[-0.02em]" />}
          <ArtistLink artistId={artist.id} inRow={inRow}>{artist.name}</ArtistLink>
        </Fragment>
      ))}
    </span>
  );
}

/** „Artyści — Tytuł” z linkami do artystów i piosenki. */
export function SongCredit({ songId, title, artists, className = '', flags = true }: {
  songId: number | null | undefined;
  title: string | null | undefined;
  artists: ArtistRef[];
  className?: string;
  flags?: boolean;
}) {
  if (songId == null || !title) return <span className={`text-slate-500 ${className}`}>brak piosenki</span>;
  return (
    <span className={className}>
      <ArtistLinks artists={artists} flags={flags} />
      {artists.length > 0 && ' — '}
      <SongLink songId={songId} className="font-semibold">{title}</SongLink>
    </span>
  );
}

export function EditionLink({ editionId, children, className = '' }: { editionId: number; children: ReactNode; className?: string }) {
  return <Link to={`/editions/${editionId}`} className={`${linkClass} ${className}`}>{children}</Link>;
}
