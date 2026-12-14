-- Strona piosenki: link Spotify, kolejność występu w finale, nazwa preselekcji.

alter table public.entry_songs add column if not exists spotify_url text;

alter table public.entries
  add column if not exists final_running_order integer check (final_running_order is null or final_running_order > 0),
  add column if not exists preselection_name text;

comment on column public.entries.running_order is 'Kolejność występu w heacie (u hosta bez heatu: w finale).';
comment on column public.entries.final_running_order is 'Kolejność występu w finale.';
comment on column public.entries.preselection_name is 'Nazwa preselekcji (np. „Melodifestivalen”); NULL = „Preselekcja <kraj>”.';

-- Host startuje bezpośrednio w finale — jego running_order to kolejność w finale.
update public.entries
set final_running_order = running_order
where is_host_entry and heat_id is null and running_order is not null and final_running_order is null;

-- Uczestnik nie może sam ustawić kolejności w finale.
create or replace function private.guard_entry_final_running_order()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_deputy_or_admin()) then
    return new;
  end if;
  new.final_running_order := case when tg_op = 'UPDATE' then old.final_running_order end;
  return new;
end;
$function$;

drop trigger if exists guard_entry_final_running_order on public.entries;
create trigger guard_entry_final_running_order
  before insert or update on public.entries
  for each row execute function private.guard_entry_final_running_order();
