-- id edycji = jej numer (ADSC 15 → /editions/15).
-- Klucze obce przechodzą na ON UPDATE CASCADE, a nowe edycje dostają id = edition_number.

alter table public.heats drop constraint heats_edition_id_fkey,
  add constraint heats_edition_id_fkey foreign key (edition_id) references public.editions(id) on update cascade on delete cascade;
alter table public.entries drop constraint entries_edition_id_fkey,
  add constraint entries_edition_id_fkey foreign key (edition_id) references public.editions(id) on update cascade on delete cascade;
alter table public.user_rankings drop constraint user_rankings_edition_id_fkey,
  add constraint user_rankings_edition_id_fkey foreign key (edition_id) references public.editions(id) on update cascade on delete cascade;
alter table public.bookmaker_odds drop constraint bookmaker_odds_edition_id_fkey,
  add constraint bookmaker_odds_edition_id_fkey foreign key (edition_id) references public.editions(id) on update cascade on delete cascade;

-- Zmiana id nie jest edycją rankingu ani kursu — nie ruszamy updated_at.
alter table public.user_rankings disable trigger trg_touch_updated_at;
alter table public.bookmaker_odds disable trigger trg_touch_updated_at;

-- Dwa kroki, żeby nowe id nie kolidowały ze starymi w trakcie zmiany.
update public.editions set id = -edition_number where id <> edition_number;
update public.editions set id = -id where id < 0;

alter table public.user_rankings enable trigger trg_touch_updated_at;
alter table public.bookmaker_odds enable trigger trg_touch_updated_at;

-- Nowe edycje: id zawsze równe numerowi edycji.
create or replace function private.edition_id_from_number()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.id := new.edition_number;
  return new;
end;
$function$;

drop trigger if exists trg_edition_id_from_number on public.editions;
create trigger trg_edition_id_from_number
  before insert or update of edition_number on public.editions
  for each row execute function private.edition_id_from_number();

select setval('public.editions_id_seq', greatest((select max(id) from public.editions), 1));
