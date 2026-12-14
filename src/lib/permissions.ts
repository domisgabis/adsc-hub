import type { UserRole } from '../types/database';

type Role = UserRole | null | undefined;

/**
 * Uprawnienia ról wyższych. To wyłącznie warstwa UI — faktyczną ochronę
 * danych muszą zapewniać polityki RLS i funkcje RPC w Supabase.
 */
export const can = {
  manageUsers: (role: Role) => role === 'admin',
  /** Tryb modyfikacji i pełni władzy na stronie edycji. */
  fullPower: (role: Role) => role === 'admin',
  /** Zgłoszenia, losowanie, punktacja, awanse, DSQ. */
  manageEditions: (role: Role) => role === 'admin' || role === 'deputy_admin',
  /** Podgląd głosów w trakcie głosowania. */
  seeLiveVotes: (role: Role) => role === 'admin',
  /** Podgląd szczegółów głosów po publikacji wyników. */
  seePublishedVotes: (role: Role) => role === 'admin' || role === 'deputy_admin',
  moderateDatabase: (role: Role) => role === 'admin' || role === 'deputy_admin' || role === 'moderator',
  technical: (role: Role) => role === 'admin' || role === 'technician',
  broadcast: (role: Role) => role === 'admin',
};

export interface ManagementLink {
  to: string;
  label: string;
}

/** Pozycje menu „Zarządzanie” dla danej roli (pusta lista = brak menu). */
export function managementMenu(role: Role): ManagementLink[] {
  const links: ManagementLink[] = [];
  if (can.manageUsers(role)) links.push({ to: '/management/users', label: 'Użytkownicy' });
  if (can.manageEditions(role)) links.push({ to: '/management/editions', label: 'Edycje i zgłoszenia' });
  if (can.seePublishedVotes(role)) {
    links.push({
      to: '/management/votes',
      label: can.seeLiveVotes(role) ? 'Podgląd głosów / Show / MP4' : 'Podgląd opublikowanych głosów',
    });
  }
  if (can.moderateDatabase(role)) links.push({ to: '/management/moderation', label: 'Moderacja bazy' });
  if (can.technical(role)) links.push({ to: '/management/technical', label: 'Narzędzia techniczne' });
  return links;
}
