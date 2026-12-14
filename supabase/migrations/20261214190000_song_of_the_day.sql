-- Piosenka dnia losowana po stronie bazy raz na dobę (północ czasu polskiego).
-- Wynik jest zapisywany w tabeli, więc w ciągu dnia nic go nie zmienia
-- (publikacja wyników edycji, akceptacja zgłoszeń itp.).

create extension if not exists pg_cron;

create table if not exists public.song_of_the_day (
  day date primary key,
  song_id bigint references public.entry_songs(id) on delete set null,
  picked_at timestamptz not null default now()
);

alter table public.song_of_the_day enable row level security;

drop policy if exists song_of_the_day_select on public.song_of_the_day;
create policy song_of_the_day_select on public.song_of_the_day
  for select to authenticated using (true);

revoke insert, update, delete on public.song_of_the_day from anon, authenticated;

-- Losuje piosenkę na dzisiejszy dzień (czas polski), jeśli jeszcze jej nie ma.
-- Pula: piosenki konkursowe z edycji z opublikowanymi wynikami; unika
-- piosenek wylosowanych w ostatnim roku, dopóki pula na to pozwala.
create or replace function private.pick_song_of_the_day()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'Europe/Warsaw')::date;
  v_song bigint;
begin
  select s.song_id into v_song from public.song_of_the_day s where s.day = v_day;
  if found then
    return v_song;
  end if;

  select es.id into v_song
  from public.entry_songs es
  join public.entries e on e.id = es.entry_id
  join public.editions ed on ed.id = e.edition_id
  where es.is_approved_for_edition
    and ed.status = 'results_published'
    and not exists (
      select 1 from public.song_of_the_day h
      where h.song_id = es.id and h.day > v_day - 365
    )
  order by random()
  limit 1;

  if v_song is null then
    -- Cała pula wykorzystana w ostatnim roku — losujemy spośród wszystkich.
    select es.id into v_song
    from public.entry_songs es
    join public.entries e on e.id = es.entry_id
    join public.editions ed on ed.id = e.edition_id
    where es.is_approved_for_edition and ed.status = 'results_published'
    order by random()
    limit 1;
  end if;

  insert into public.song_of_the_day (day, song_id)
  values (v_day, v_song)
  on conflict (day) do nothing;

  select s.song_id into v_song from public.song_of_the_day s where s.day = v_day;
  return v_song;
end;
$$;

revoke all on function private.pick_song_of_the_day() from public, anon, authenticated;

-- Odczyt dla frontendu. Gdyby zadanie cron z jakiegoś powodu nie zadziałało,
-- pierwsze zapytanie danego dnia wylosuje piosenkę (raz — potem jest zapisana).
create or replace function public.get_song_of_the_day()
returns bigint
language sql
security definer
set search_path = ''
as $$
  select private.pick_song_of_the_day();
$$;

revoke all on function public.get_song_of_the_day() from public, anon;
grant execute on function public.get_song_of_the_day() to authenticated;

-- pg_cron działa w UTC: północ w Polsce to 23:00 UTC zimą i 22:00 UTC latem.
-- Zadanie uruchamia się o obu godzinach; to, które nie trafia w północ,
-- nic nie zmienia (piosenka na ten dzień już istnieje).
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'song-of-the-day';
end;
$$;

select cron.schedule('song-of-the-day', '0 22,23 * * *', $$select private.pick_song_of_the_day();$$);

-- Piosenka na dziś od razu.
select private.pick_song_of_the_day();
