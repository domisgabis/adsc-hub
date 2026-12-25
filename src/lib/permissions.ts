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
  /** Nazwa i daty cudzych preselekcji (swoje edytuje też ich właściciel). */
  editPreselections: (role: Role) => role === 'admin',
  /** Podgląd głosów w trakcie głosowania. */
  seeLiveVotes: (role: Role) => role === 'admin',
  /** „Edytuj bazę”: artyści i piosenki. */
  moderateDatabase: (role: Role) => role === 'admin' || role === 'deputy_admin' || role === 'moderator' || role === 'technician',
  /** Treść strony „O konkursie” (każda rola wyższa). */
  editAbout: (role: Role) => role === 'admin' || role === 'deputy_admin' || role === 'moderator' || role === 'technician',
  technical: (role: Role) => role === 'admin' || role === 'technician',
  /** Rodzaje zadań na liście „Do zrobienia”. */
  manageTodos: (role: Role) => role === 'admin',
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
  if (can.manageEditions(role)) links.push({ to: '/management/submissions', label: 'Zgłoszenia' });
  if (can.manageTodos(role)) links.push({ to: '/management/todos', label: 'Zadania uczestników' });
  if (can.moderateDatabase(role)) links.push({ to: '/management/database', label: 'Edytuj bazę' });
  if (can.technical(role)) links.push({ to: '/management/technical', label: 'Narzędzia techniczne' });
  return links;
}
