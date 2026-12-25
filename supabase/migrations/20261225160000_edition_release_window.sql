-- Widełki daty wydania piosenek w edycji (obie daty włącznie, NULL = bez
-- ograniczenia z tej strony). Tylko informacja w szczegółach edycji —
-- zgłoszenia sprawdza się ręcznie.

alter table public.editions
  add column song_release_from date,
  add column song_release_to date,
  add constraint editions_song_release_check check (song_release_from <= song_release_to);

notify pgrst, 'reload schema';
