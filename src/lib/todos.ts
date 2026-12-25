import { editionPath, type EditionTab } from './editionStage';
import type { edition_status_enum, my_todo, todo_rule } from '../types/database';

/**
 * Lista „Do zrobienia”. Zadania wylicza baza (RPC get_my_todos) z rodzajów
 * skonfigurowanych przez admina, preferencji z profilu i stanu edycji.
 */

/** Zakładki edycji, do których może prowadzić zadanie. */
export const TODO_TABS: Array<{ value: EditionTab; label: string }> = [
  { value: 'start', label: 'Strona główna edycji' },
  { value: 'submit', label: 'Zgłoszenie' },
  { value: 'preselections', label: 'Preselekcje' },
  { value: 'ranking', label: 'Mój ranking' },
  { value: 'heats', label: 'Heaty' },
  { value: 'final', label: 'Finał' },
  { value: 'bookmaker', label: 'Bukmacherka' },
  { value: 'awards', label: 'Nagrody specjalne' },
];

/** Etapy, na których zadanie może być na liście (używane w harmonogramie edycji). */
export const TODO_STAGES: edition_status_enum[] = [
  'submissions_open', 'submissions_review', 'heats_voting', 'heats_closed', 'heats_show', 'final_voting', 'final_closed', 'final_show',
];

/** Reguły obsługiwane przez get_my_todos: kto dostaje zadanie i kiedy znika jako wykonane. */
export const TODO_RULES: Record<todo_rule, { label: string; help: string; placeholders: string[] }> = {
  submission: { label: 'Wysłanie zgłoszenia', help: 'Dla osób bez wysłanego zgłoszenia. Znika po wysłaniu.', placeholders: [] },
  close_preselection: { label: 'Zakończenie własnych preselekcji', help: 'Dla osób z zaakceptowanymi, niezamkniętymi preselekcjami. Znika po ich zamknięciu.', placeholders: [] },
  preselection_winner: { label: 'Zgłoszenie zwycięzcy preselekcji', help: 'Dla osób, które zamknęły swoje preselekcje. Znika po zgłoszeniu zwycięzcy.', placeholders: [] },
  preselection_vote: { label: 'Głos w preselekcjach', help: 'Osobne zadanie dla każdych preselekcji z otwartym głosowaniem w hubie. Znika po oddaniu głosu.', placeholders: ['{kraj}'] },
  heat_vote: { label: 'Głos w heacie', help: 'Osobne zadanie dla każdego heatu z otwartym głosowaniem. Znika po oddaniu głosu.', placeholders: ['{heat}', '{rola}'] },
  final_vote: { label: 'Głos w finale', help: 'Gdy głosowanie w finale jest otwarte. Znika po oddaniu głosu.', placeholders: ['{rola}'] },
  heat_odds: { label: 'Oddsy dla heatu', help: 'Osobne zadanie dla każdego heatu przy otwartej bukmacherce. Znika po wpisaniu typów dla wszystkich krajów heatu.', placeholders: ['{heat}'] },
  final_odds: { label: 'Oddsy dla finału', help: 'Gdy bukmacherka jest otwarta i są już finaliści. Znika po wpisaniu typów na zwycięstwo dla wszystkich finalistów.', placeholders: [] },
  manual: { label: 'Bez sprawdzania (własne zadanie)', help: 'Dla wszystkich, którzy chcą ten rodzaj. Znika po usunięciu przez uczestnika albo po terminie.', placeholders: [] },
};

export function isTodoTab(target: string): target is EditionTab {
  return TODO_TABS.some((tab) => tab.value === target);
}

export function todoTargetLabel(target: string): string {
  return TODO_TABS.find((tab) => tab.value === target)?.label ?? target;
}

/** Adres zadania; link do heatu albo preselekcji otwiera od razu właściwy heat/kraj. */
export function todoHref(todo: Pick<my_todo, 'target' | 'rule' | 'edition_id' | 'ref_id'>): string {
  if (!isTodoTab(todo.target)) return todo.target;
  const opensRef = (todo.target === 'heats' && (todo.rule === 'heat_vote' || todo.rule === 'heat_odds'))
    || (todo.target === 'preselections' && todo.ref_id > 0);
  return editionPath(todo.edition_id, todo.target, opensRef ? todo.ref_id : null);
}

export const todoKey = (todo: my_todo) => `${todo.todo_type_id}:${todo.edition_id}:${todo.ref_id}`;
