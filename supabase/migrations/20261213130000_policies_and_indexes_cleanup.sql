-- =============================================================================
-- Porządki po 20261213120000: duplikaty indeksów i nakładające się polityki
-- =============================================================================

-- Indeksy, które już istniały pod inną nazwą, lub są pokryte przez UNIQUE.
drop index if exists public.idx_artist_aliases_artist;
drop index if exists public.idx_editions_host;
drop index if exists public.idx_entries_edition;
drop index if exists public.idx_entries_heat;
drop index if exists public.idx_entry_songs_entry;
drop index if exists public.idx_heats_edition;
drop index if exists public.idx_song_artists_artist;
drop index if exists public.idx_support_tickets_user;
drop index if exists public.idx_vote_items_song;
drop index if exists public.idx_votes_voter;
drop index if exists public.idx_votes_heat_id;                -- pokryty przez votes_heat_id_voter_user_id_key
drop index if exists public.idx_preselection_votes_entry_id;  -- pokryty przez preselection_votes_entry_id_voter_user_id_key
drop index if exists public.idx_heats_edition_id;             -- pokryty przez heats_edition_id_heat_number_key

-- -----------------------------------------------------------------------------
-- Polityki: jedna polityka na (rola, akcja). Polityki „*_manage FOR ALL”
-- dublowały SELECT — rozbite na INSERT/UPDATE/DELETE.
-- -----------------------------------------------------------------------------

-- artists / artist_aliases: odczyt wszyscy, zmiany moderator+
drop policy artists_mod_plus_manage on public.artists;
create policy artists_insert_mod on public.artists for insert to authenticated with check ((select private.is_moderator_plus()));
create policy artists_update_mod on public.artists for update to authenticated using ((select private.is_moderator_plus())) with check ((select private.is_moderator_plus()));
create policy artists_delete_mod on public.artists for delete to authenticated using ((select private.is_moderator_plus()));

drop policy artist_aliases_mod_plus_manage on public.artist_aliases;
create policy artist_aliases_insert_mod on public.artist_aliases for insert to authenticated with check ((select private.is_moderator_plus()));
create policy artist_aliases_update_mod on public.artist_aliases for update to authenticated using ((select private.is_moderator_plus())) with check ((select private.is_moderator_plus()));
create policy artist_aliases_delete_mod on public.artist_aliases for delete to authenticated using ((select private.is_moderator_plus()));

-- countries: zmiany tylko admin
drop policy countries_admin_manage on public.countries;
create policy countries_insert_admin on public.countries for insert to authenticated with check ((select private.is_admin()));
create policy countries_update_admin on public.countries for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy countries_delete_admin on public.countries for delete to authenticated using ((select private.is_admin()));

-- editions / heats / heat_point_rules: zmiany deputy+
drop policy editions_deputy_plus_manage on public.editions;
create policy editions_insert_deputy on public.editions for insert to authenticated with check ((select private.is_deputy_or_admin()));
create policy editions_update_deputy on public.editions for update to authenticated using ((select private.is_deputy_or_admin())) with check ((select private.is_deputy_or_admin()));
create policy editions_delete_deputy on public.editions for delete to authenticated using ((select private.is_deputy_or_admin()));

drop policy heats_deputy_plus_manage on public.heats;
create policy heats_insert_deputy on public.heats for insert to authenticated with check ((select private.is_deputy_or_admin()));
create policy heats_update_deputy on public.heats for update to authenticated using ((select private.is_deputy_or_admin())) with check ((select private.is_deputy_or_admin()));
create policy heats_delete_deputy on public.heats for delete to authenticated using ((select private.is_deputy_or_admin()));

drop policy heat_point_rules_deputy_plus_manage on public.heat_point_rules;
create policy heat_point_rules_insert_deputy on public.heat_point_rules for insert to authenticated with check ((select private.is_deputy_or_admin()));
create policy heat_point_rules_update_deputy on public.heat_point_rules for update to authenticated using ((select private.is_deputy_or_admin())) with check ((select private.is_deputy_or_admin()));
create policy heat_point_rules_delete_deputy on public.heat_point_rules for delete to authenticated using ((select private.is_deputy_or_admin()));

-- entries: właściciel (kolumny pilnuje private.guard_entries) lub deputy+
drop policy entries_deputy_plus_manage on public.entries;
drop policy entries_user_insert_own on public.entries;
drop policy entries_user_update_own on public.entries;
create policy entries_insert on public.entries for insert to authenticated
  with check (user_id = (select auth.uid()) or (select private.is_deputy_or_admin()));
create policy entries_update on public.entries for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_deputy_or_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_deputy_or_admin()));
create policy entries_delete_deputy on public.entries for delete to authenticated
  using ((select private.is_deputy_or_admin()));

-- entry_songs: właściciel zgłoszenia (pilnuje private.guard_entry_songs) lub deputy+
drop policy entry_songs_deputy_plus_manage on public.entry_songs;
drop policy entry_songs_owner_manage on public.entry_songs;
create policy entry_songs_insert on public.entry_songs for insert to authenticated
  with check ((select private.is_deputy_or_admin())
    or exists (select 1 from public.entries en where en.id = entry_songs.entry_id and en.user_id = (select auth.uid())));
create policy entry_songs_update on public.entry_songs for update to authenticated
  using ((select private.is_deputy_or_admin())
    or exists (select 1 from public.entries en where en.id = entry_songs.entry_id and en.user_id = (select auth.uid())))
  with check ((select private.is_deputy_or_admin())
    or exists (select 1 from public.entries en where en.id = entry_songs.entry_id and en.user_id = (select auth.uid())));
create policy entry_songs_delete on public.entry_songs for delete to authenticated
  using ((select private.is_deputy_or_admin())
    or exists (select 1 from public.entries en where en.id = entry_songs.entry_id and en.user_id = (select auth.uid())));

-- song_artists: właściciel zgłoszenia (pilnuje private.guard_song_artists) lub moderator+
drop policy song_artists_owner_or_mod_manage on public.song_artists;
create policy song_artists_insert on public.song_artists for insert to authenticated
  with check ((select private.is_moderator_plus()) or exists (
    select 1 from public.entry_songs es join public.entries en on en.id = es.entry_id
    where es.id = song_artists.song_id and en.user_id = (select auth.uid())));
create policy song_artists_update on public.song_artists for update to authenticated
  using ((select private.is_moderator_plus()) or exists (
    select 1 from public.entry_songs es join public.entries en on en.id = es.entry_id
    where es.id = song_artists.song_id and en.user_id = (select auth.uid())))
  with check ((select private.is_moderator_plus()) or exists (
    select 1 from public.entry_songs es join public.entries en on en.id = es.entry_id
    where es.id = song_artists.song_id and en.user_id = (select auth.uid())));
create policy song_artists_delete on public.song_artists for delete to authenticated
  using ((select private.is_moderator_plus()) or exists (
    select 1 from public.entry_songs es join public.entries en on en.id = es.entry_id
    where es.id = song_artists.song_id and en.user_id = (select auth.uid())));

-- profiles: odczyt wszyscy; zmiana własnego (kolumny pilnuje private.guard_profiles) lub admin
drop policy profiles_admin_all on public.profiles;
drop policy profiles_update_own on public.profiles;
create policy profiles_insert_admin on public.profiles for insert to authenticated with check ((select private.is_admin()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));
create policy profiles_delete_admin on public.profiles for delete to authenticated using ((select private.is_admin()));

-- stat_queries: odczyt publicznych lub technik/admin; zmiany technik/admin
drop policy stat_queries_tech_admin_manage on public.stat_queries;
create policy stat_queries_insert_tech on public.stat_queries for insert to authenticated with check ((select private.is_technician_or_admin()));
create policy stat_queries_update_tech on public.stat_queries for update to authenticated using ((select private.is_technician_or_admin())) with check ((select private.is_technician_or_admin()));
create policy stat_queries_delete_tech on public.stat_queries for delete to authenticated using ((select private.is_technician_or_admin()));
