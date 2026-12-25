-- Etapy między zamknięciem głosowania a show. Są potrzebne, bo od etapu „show”
-- głosy są publiczne — bez nich wyniki byłyby widoczne przed show.
-- Osobna migracja: nowych wartości ENUM nie można użyć w tej samej transakcji.

alter type public.edition_status_enum add value if not exists 'heats_closed' before 'heats_show';
alter type public.edition_status_enum add value if not exists 'final_closed' before 'final_show';
