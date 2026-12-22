-- Flaga „wystąpił na Eurowizji”. Taki artysta nie może już być zgłoszony do
-- ADSC; jego wcześniejsze starty (sprzed występu na ESC) zostają bez zmian.
alter table public.artists add column if not exists is_esc_artist boolean not null default false;

comment on column public.artists.is_esc_artist is 'Artysta wystąpił na Eurowizji — nie może być zgłaszany do nowych edycji ADSC.';

-- Blokada po stronie bazy: uczestnik nie doda artysty eurowizyjnego do
-- zgłoszenia. Moderatorzy (poprawki historyczne) i funkcje security definer
-- (np. merge_artists) są pomijani.
create or replace function private.block_esc_artist_in_submission()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_moderator_plus()) then
    return new;
  end if;
  if exists (select 1 from public.artists a where a.id = new.artist_id and a.is_esc_artist) then
    raise exception 'Artysta „%” wystąpił na Eurowizji i nie może startować w ADSC.',
      (select a.canonical_name from public.artists a where a.id = new.artist_id)
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.block_esc_artist_in_submission() from public, anon, authenticated;

drop trigger if exists trg_block_esc_artist on public.submission_song_artists;
create trigger trg_block_esc_artist before insert or update of artist_id on public.submission_song_artists
  for each row execute function private.block_esc_artist_in_submission();

-- Scalanie artystów zachowuje flagę, jeśli miał ją którykolwiek z nich.
create or replace function public.merge_artists(p_source bigint, p_target bigint, p_keep_name_as_alias boolean default true)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_source public.artists%rowtype;
  v_target public.artists%rowtype;
begin
  if not private.is_moderator_plus() then
    raise exception 'Brak uprawnień.' using errcode = '42501';
  end if;
  if p_source = p_target then
    raise exception 'Wybierz innego artystę docelowego.';
  end if;
  select * into v_source from public.artists where id = p_source for update;
  select * into v_target from public.artists where id = p_target for update;
  if v_source.id is null or v_target.id is null then
    raise exception 'Nie znaleziono artysty.';
  end if;

  delete from public.song_artists sa
  where sa.artist_id = p_source
    and exists (select 1 from public.song_artists t where t.song_id = sa.song_id and t.artist_id = p_target);
  update public.song_artists set artist_id = p_target where artist_id = p_source;

  delete from public.submission_song_artists sa
  where sa.artist_id = p_source
    and exists (select 1 from public.submission_song_artists t where t.submission_song_id = sa.submission_song_id and t.artist_id = p_target);
  update public.submission_song_artists set artist_id = p_target where artist_id = p_source;

  update public.artist_aliases set artist_id = p_target where artist_id = p_source;
  if p_keep_name_as_alias
     and lower(v_source.canonical_name) <> lower(v_target.canonical_name)
     and not exists (select 1 from public.artist_aliases where artist_id = p_target and lower(alias_name) = lower(v_source.canonical_name)) then
    insert into public.artist_aliases (artist_id, alias_name) values (p_target, v_source.canonical_name);
  end if;

  update public.artists
  set country_id = coalesce(country_id, v_source.country_id),
      image_url = coalesce(image_url, v_source.image_url),
      is_esc_artist = is_esc_artist or v_source.is_esc_artist
  where id = p_target;
  delete from public.artists where id = p_source;
end;
$$;
