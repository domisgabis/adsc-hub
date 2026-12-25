-- Limit wyświetleń piosenek w edycji (NULL = bez limitu). Wartość jest tylko
-- informacją w szczegółach edycji — zgłoszenia sprawdza się ręcznie.

alter table public.editions
  add column views_limit bigint
    constraint editions_views_limit_check check (views_limit > 0);

notify pgrst, 'reload schema';
