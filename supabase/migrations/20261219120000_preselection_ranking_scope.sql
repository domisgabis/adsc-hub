-- Nowy zakres rankingu użytkownika: ranking kandydatek jednej preselekcji.
-- Osobna migracja, bo nowej wartości ENUM-a nie można użyć w tej samej transakcji.
alter type public.ranking_scope_enum add value if not exists 'preselection';
