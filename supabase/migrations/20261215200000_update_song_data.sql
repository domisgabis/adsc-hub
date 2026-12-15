-- Edycja danych piosenki z panelu „Edytuj bazę” (moderator, technik, zastępca, admin).
-- entry_songs ma polityki zapisu tylko dla zastępcy i admina (wyniki, role, zatwierdzanie),
-- więc moderatorzy dostają wąską funkcję: tytuł, linki, timestamp recapu i lista artystów.
-- Zmiany trafiają też do kopii piosenki w zgłoszeniu (submission_songs), żeby obie zgadzały się.

create or replace function public.update_song_data(
  p_song_id bigint,
  p_title text,
  p_youtube_url text,
  p_spotify_url text,
  p_recap_timestamp_sec integer,
  p_artist_ids bigint[]
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := nullif(btrim(p_title), '');
  v_youtube text := nullif(btrim(p_youtube_url), '');
  v_spotify text := nullif(btrim(p_spotify_url), '');
begin
  if not private.is_moderator_plus() then
    raise exception 'Brak uprawnień do edycji bazy.' using errcode = '42501';
  end if;
  if v_title is null then
    raise exception 'Tytuł nie może być pusty.';
  end if;
  if v_youtube is null or v_youtube !~ '^https?://' then
    raise exception 'Podaj poprawny link do YouTube.';
  end if;
  if v_spotify is not null and v_spotify !~ '^https://' then
    raise exception 'Link do Spotify musi zaczynać się od https://';
  end if;
  if p_recap_timestamp_sec is not null and p_recap_timestamp_sec < 0 then
    raise exception 'Timestamp recapu nie może być ujemny.';
  end if;
  if coalesce(cardinality(p_artist_ids), 0) = 0 then
    raise exception 'Piosenka musi mieć co najmniej jednego artystę.';
  end if;
  if cardinality(p_artist_ids) <> (select count(distinct a) from unnest(p_artist_ids) a) then
    raise exception 'Artysta jest na liście więcej niż raz.';
  end if;

  update public.entry_songs
     set title = v_title,
         youtube_url = v_youtube,
         spotify_url = v_spotify,
         recap_timestamp_sec = p_recap_timestamp_sec
   where id = p_song_id;
  if not found then
    raise exception 'Nie ma takiej piosenki.';
  end if;

  delete from public.song_artists where song_id = p_song_id;
  insert into public.song_artists (song_id, artist_id, artist_order)
  select p_song_id, a.artist_id, a.ord::smallint
    from unnest(p_artist_ids) with ordinality as a(artist_id, ord);

  update public.submission_songs
     set title = v_title,
         youtube_url = v_youtube,
         spotify_url = v_spotify,
         recap_timestamp_sec = p_recap_timestamp_sec
   where song_id = p_song_id;

  delete from public.submission_song_artists
   where submission_song_id in (select id from public.submission_songs where song_id = p_song_id);
  insert into public.submission_song_artists (submission_song_id, artist_id, artist_order)
  select ss.id, a.artist_id, a.ord::smallint
    from public.submission_songs ss
    cross join unnest(p_artist_ids) with ordinality as a(artist_id, ord)
   where ss.song_id = p_song_id;
end;
$$;

revoke all on function public.update_song_data(bigint, text, text, text, integer, bigint[]) from public, anon;
grant execute on function public.update_song_data(bigint, text, text, text, integer, bigint[]) to authenticated;
