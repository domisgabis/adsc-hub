-- =============================================================================
-- ADSC Hub — utwardzenie bezpieczeństwa i zgodność schematu z frontendem
-- =============================================================================
-- Zasada: polityki RLS mówią, CZYJ jest wiersz; triggery "guard_*" mówią, KTÓRE
-- kolumny i KIEDY zwykły uczestnik może zmienić. Triggery strażników działają
-- tylko dla wywołań z API (current_user = authenticated/anon). Funkcje
-- SECURITY DEFINER (RPC) działają jako właściciel i omijają strażników celowo.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Martwy kod
-- -----------------------------------------------------------------------------
drop function if exists private.has_any_role(public.user_role_enum[]);
drop function if exists private.has_role(public.user_role_enum);
drop type if exists public.user_role_enum;

-- created_by ma DEFAULT auth.uid() i NOT NULL — trigger był zbędny.
drop trigger if exists trg_set_invite_created_by on public.invites;
drop function if exists public.set_invite_created_by();

-- Limit artystów liczony był tylko przy wstawianiu song_artists (zanim piosenka
-- mogła być zatwierdzona), więc nigdy nie działał. Zastąpiony niżej.
drop trigger if exists trg_enforce_artist_max_3_editions on public.song_artists;
drop function if exists public.enforce_artist_max_3_editions();

-- Liczba awansów: NULL = według reguły edycji (tak działa frontend).
drop function if exists public.recalculate_heat_qualifiers(bigint);

-- Stara sygnatura głosowania przyjmowała kategorię głosu od klienta.
drop function if exists public.submit_vote_from_ranking(bigint, public.vote_bucket_enum);

-- Widok security_invoker widział tylko własne typy (RLS) — zastąpiony funkcją.
drop view if exists public.bookmaker_published_odds;

grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 1. Ograniczenia i indeksy
-- -----------------------------------------------------------------------------
alter table public.heats alter column qualifiers_count drop not null;
alter table public.heats alter column qualifiers_count drop default;
update public.heats set qualifiers_count = null where not qualifiers_manual_override;
alter table public.heats add constraint heats_qualifiers_override_consistent
  check (qualifiers_manual_override = (qualifiers_count is not null));

alter table public.heats alter column heat_number set not null;
alter table public.heats add constraint heats_edition_id_heat_number_key unique (edition_id, heat_number);
create unique index heats_one_final_per_edition on public.heats (edition_id) where is_final;

alter table public.profiles add constraint profiles_display_name_not_blank
  check (btrim(display_name) <> '' and char_length(display_name) <= 60);

create unique index entry_songs_one_approved_per_entry on public.entry_songs (entry_id) where is_approved_for_edition;

alter table public.votes drop constraint votes_heat_id_voter_user_id_vote_bucket_key;
alter table public.votes add constraint votes_heat_id_voter_user_id_key unique (heat_id, voter_user_id);

alter table public.preselection_votes drop constraint preselection_votes_entry_id_song_id_voter_user_id_key;
alter table public.preselection_votes add constraint preselection_votes_entry_id_voter_user_id_key unique (entry_id, voter_user_id);
alter table public.preselection_votes add constraint preselection_votes_points_check check (points = 1);

alter table public.user_rankings add constraint user_rankings_unique_scope
  unique nulls not distinct (user_id, edition_id, scope, heat_id);

alter table public.support_tickets add constraint support_tickets_text_check
  check (btrim(title) <> '' and btrim(description) <> '');

-- Indeksy pod klucze obce (RLS i JOIN-y).
create index if not exists idx_entries_edition on public.entries (edition_id);
create index if not exists idx_entries_heat on public.entries (heat_id);
create index if not exists idx_entries_country on public.entries (country_id);
create index if not exists idx_entries_reviewed_by on public.entries (reviewed_by);
create index if not exists idx_entry_songs_entry on public.entry_songs (entry_id);
create index if not exists idx_song_artists_artist on public.song_artists (artist_id);
create index if not exists idx_artist_aliases_artist on public.artist_aliases (artist_id);
create index if not exists idx_heats_edition on public.heats (edition_id);
create index if not exists idx_votes_voter on public.votes (voter_user_id);
create index if not exists idx_votes_voter_country on public.votes (voter_country_id);
create index if not exists idx_vote_items_song on public.vote_items (song_id);
create index if not exists idx_preselection_votes_song on public.preselection_votes (song_id);
create index if not exists idx_preselection_votes_voter on public.preselection_votes (voter_user_id);
create index if not exists idx_user_rankings_edition on public.user_rankings (edition_id);
create index if not exists idx_user_rankings_heat on public.user_rankings (heat_id);
create index if not exists idx_user_ranking_items_song on public.user_ranking_items (song_id);
create index if not exists idx_bookmaker_odds_entry on public.bookmaker_odds (entry_id);
create index if not exists idx_bookmaker_odds_voter on public.bookmaker_odds (voter_user_id);
create index if not exists idx_editions_host on public.editions (host_user_id);
create index if not exists idx_invites_created_by on public.invites (created_by);
create index if not exists idx_invites_used_by on public.invites (used_by);
create index if not exists idx_support_tickets_user on public.support_tickets (user_id);
create index if not exists idx_email_templates_updated_by on public.email_templates (updated_by);
create index if not exists idx_discord_notifications_created_by on public.discord_notifications (created_by);
create index if not exists idx_stat_queries_created_by on public.stat_queries (created_by);

-- -----------------------------------------------------------------------------
-- 2. updated_at ustawiane przez bazę
-- -----------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_touch_updated_at before update on public.profiles for each row execute function private.touch_updated_at();
create trigger trg_touch_updated_at before update on public.support_tickets for each row execute function private.touch_updated_at();
create trigger trg_touch_updated_at before update on public.stat_queries for each row execute function private.touch_updated_at();
create trigger trg_touch_updated_at before update on public.email_templates for each row execute function private.touch_updated_at();
create trigger trg_touch_updated_at before update on public.bookmaker_odds for each row execute function private.touch_updated_at();
create trigger trg_touch_updated_at before update on public.user_rankings for each row execute function private.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Pomocnicze: wpisy startujące w heacie / finale, edytowalność zgłoszenia
-- -----------------------------------------------------------------------------
create or replace function private.heat_entries(p_heat_id bigint)
returns setof public.entries
language sql stable security definer set search_path = '' as $$
  select en.*
  from public.entries en
  join public.heats h on h.edition_id = en.edition_id
  where h.id = p_heat_id
    and en.status = 'accepted'
    and case
          when h.is_final then coalesce(en.qualified_to_final, false) or en.is_host_entry
          else en.heat_id = h.id and not en.is_host_entry
        end;
$$;

-- Czy właściciel może jeszcze swobodnie edytować zgłoszenie (zgodnie z UI).
create or replace function private.entry_open_for_owner(p_entry_id bigint)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select e.status = 'submissions_open'
       and (e.submissions_opens_at is null or now() >= e.submissions_opens_at)
       and (e.submissions_closes_at is null or now() <= e.submissions_closes_at)
       and en.status in ('draft', 'submitted', 'withdrawn')
       and not coalesce(p.banned_until_edition_number >= e.edition_number, false)
    from public.entries en
    join public.editions e on e.id = en.edition_id
    left join public.profiles p on p.id = en.user_id
    where en.id = p_entry_id
  ), false);
$$;

-- -----------------------------------------------------------------------------
-- 4. Strażnicy kolumn
-- -----------------------------------------------------------------------------
create or replace function private.guard_profiles()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if old.id = (select auth.uid()) and old.role = 'admin' and new.role is distinct from old.role then
    raise exception 'Nie możesz odebrać sobie roli administratora.' using errcode = '42501';
  end if;

  if (select private.is_admin()) then
    return new;
  end if;

  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.country_id is distinct from old.country_id
     or new.banned_until_edition_number is distinct from old.banned_until_edition_number
     or new.ban_reason is distinct from old.ban_reason
     or new.created_at is distinct from old.created_at then
    raise exception 'Możesz zmienić tylko nick i ustawienia powiadomień.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger trg_guard_profiles before update on public.profiles
  for each row execute function private.guard_profiles();

create or replace function private.guard_entries()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_edition public.editions%rowtype;
  v_profile public.profiles%rowtype;
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_deputy_or_admin()) then
    return new;
  end if;

  if tg_op = 'UPDATE' and (new.edition_id <> old.edition_id or new.user_id <> old.user_id) then
    raise exception 'Nie można przenieść zgłoszenia.' using errcode = '42501';
  end if;

  select * into v_edition from public.editions where id = new.edition_id;
  select * into v_profile from public.profiles where id = v_uid;

  if v_edition.id is null then
    raise exception 'Nie znaleziono edycji.';
  end if;
  if v_edition.status <> 'submissions_open'
     or (v_edition.submissions_opens_at is not null and now() < v_edition.submissions_opens_at)
     or (v_edition.submissions_closes_at is not null and now() > v_edition.submissions_closes_at) then
    raise exception 'Przyjmowanie zgłoszeń w tej edycji jest zamknięte.' using errcode = '42501';
  end if;
  if v_profile.country_id is null then
    raise exception 'Twój profil nie ma przypisanego kraju.' using errcode = '42501';
  end if;
  if coalesce(v_profile.banned_until_edition_number >= v_edition.edition_number, false) then
    raise exception 'Ban DSQ obejmuje tę edycję.' using errcode = '42501';
  end if;
  if new.status not in ('draft', 'submitted', 'withdrawn') then
    raise exception 'Niedozwolony status zgłoszenia.' using errcode = '42501';
  end if;

  new.country_id := v_profile.country_id;
  new.is_host_entry := coalesce(v_edition.host_user_id = v_uid, false);

  if tg_op = 'INSERT' then
    new.heat_id := null;
    new.running_order := null;
    new.qualified_to_final := null;
    new.is_dsq := false;
    new.dsq_reason := null;
    new.dsq_at := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.created_at := now();
    new.submitted_at := case when new.status = 'submitted' then now() end;
  else
    if old.status in ('accepted', 'rejected') then
      raise exception 'Zgłoszenie zostało już rozpatrzone — zmiany są możliwe tylko przez organizatorów.' using errcode = '42501';
    end if;
    new.heat_id := old.heat_id;
    new.running_order := old.running_order;
    new.qualified_to_final := old.qualified_to_final;
    new.is_dsq := old.is_dsq;
    new.dsq_reason := old.dsq_reason;
    new.dsq_at := old.dsq_at;
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
    new.created_at := old.created_at;
    new.submitted_at := case
      when new.status <> 'submitted' then null
      when old.status = 'submitted' then old.submitted_at
      else now()
    end;
  end if;
  return new;
end;
$$;

create trigger trg_guard_entries before insert or update on public.entries
  for each row execute function private.guard_entries();

create or replace function private.guard_entry_songs()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_row public.entry_songs%rowtype;
  v_entry public.entries%rowtype;
  v_edition_status public.edition_status_enum;
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_deputy_or_admin()) then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;

  if tg_op = 'UPDATE' and new.entry_id <> old.entry_id then
    raise exception 'Nie można przenieść piosenki do innego zgłoszenia.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and new.is_approved_for_edition then
    raise exception 'Zatwierdzać piosenki mogą tylko organizatorzy.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.is_approved_for_edition is distinct from old.is_approved_for_edition then
    raise exception 'Zatwierdzać piosenki mogą tylko organizatorzy.' using errcode = '42501';
  end if;

  if private.entry_open_for_owner(v_row.entry_id) then
    return coalesce(new, old);
  end if;

  -- Wybór zwycięskiej piosenki preselekcji (zamiana ról primary ↔ kandydatka),
  -- dopóki organizator nie zatwierdził piosenki do edycji.
  select * into v_entry from public.entries where id = v_row.entry_id;
  select status into v_edition_status from public.editions where id = v_entry.edition_id;
  if tg_op = 'UPDATE'
     and v_entry.selection_type = 'preselection'
     and v_entry.status in ('submitted', 'accepted')
     and v_edition_status in ('submissions_open', 'submissions_review')
     and not exists (select 1 from public.entry_songs s where s.entry_id = v_entry.id and s.is_approved_for_edition)
     and old.song_role in ('primary', 'preselection_candidate')
     and new.song_role in ('primary', 'preselection_candidate')
     and (new.title, new.youtube_url, new.recap_timestamp_sec, new.backup_priority, new.created_at)
         is not distinct from (old.title, old.youtube_url, old.recap_timestamp_sec, old.backup_priority, old.created_at) then
    return new;
  end if;

  raise exception 'Tego zgłoszenia nie można już edytować.' using errcode = '42501';
end;
$$;

create trigger trg_guard_entry_songs before insert or update or delete on public.entry_songs
  for each row execute function private.guard_entry_songs();

create or replace function private.guard_song_artists()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_moderator_plus()) then
    return coalesce(new, old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if not private.entry_open_for_owner((select es.entry_id from public.entry_songs es where es.id = new.song_id)) then
      raise exception 'Tego zgłoszenia nie można już edytować.' using errcode = '42501';
    end if;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    if not private.entry_open_for_owner((select es.entry_id from public.entry_songs es where es.id = old.song_id)) then
      raise exception 'Tego zgłoszenia nie można już edytować.' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger trg_guard_song_artists before insert or update or delete on public.song_artists
  for each row execute function private.guard_song_artists();

-- -----------------------------------------------------------------------------
-- 5. Limit 3 startów artysty w edycjach głównych
-- -----------------------------------------------------------------------------
create or replace function private.assert_artist_limit(p_artist_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  select count(distinct en.edition_id) into v_count
  from public.song_artists sa
  join public.entry_songs es on es.id = sa.song_id
  join public.entries en on en.id = es.entry_id
  where sa.artist_id = p_artist_id
    and en.status = 'accepted'
    and es.is_approved_for_edition
    and es.song_role <> 'preselection_candidate';

  if v_count > 3 then
    raise exception 'Artysta „%” osiągnął już limit 3 startów w edycjach głównych.',
      (select a.canonical_name from public.artists a where a.id = p_artist_id);
  end if;
end;
$$;

create or replace function private.enforce_artist_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_artist bigint;
begin
  if tg_table_name = 'song_artists' then
    perform private.assert_artist_limit(new.artist_id);
  elsif tg_table_name = 'entry_songs' then
    for v_artist in select sa.artist_id from public.song_artists sa where sa.song_id = new.id loop
      perform private.assert_artist_limit(v_artist);
    end loop;
  elsif tg_table_name = 'entries' then
    for v_artist in
      select sa.artist_id
      from public.song_artists sa
      join public.entry_songs es on es.id = sa.song_id
      where es.entry_id = new.id and es.is_approved_for_edition
    loop
      perform private.assert_artist_limit(v_artist);
    end loop;
  end if;
  return new;
end;
$$;

create trigger trg_artist_limit after insert or update of artist_id, song_id on public.song_artists
  for each row execute function private.enforce_artist_limit();
create trigger trg_artist_limit after update of is_approved_for_edition, song_role on public.entry_songs
  for each row when (new.is_approved_for_edition) execute function private.enforce_artist_limit();
create trigger trg_artist_limit after update of status on public.entries
  for each row when (new.status = 'accepted') execute function private.enforce_artist_limit();

-- -----------------------------------------------------------------------------
-- 6. Polityki RLS
-- -----------------------------------------------------------------------------
-- Aplikacja wymaga logowania, a anon nie ma grantów na tabele — polityki dla
-- anon były martwe.
alter policy artist_aliases_select_all on public.artist_aliases to authenticated;
alter policy artists_select_all on public.artists to authenticated;
alter policy countries_select_all on public.countries to authenticated;
alter policy editions_select_all on public.editions to authenticated;
alter policy heat_point_rules_select_all on public.heat_point_rules to authenticated;
alter policy heats_select_all on public.heats to authenticated;

-- Szablony e-maili tylko dla techników/adminów (polityka *_manage obejmuje SELECT).
drop policy email_templates_select_authenticated on public.email_templates;

-- Zgłoszenia o błędach: nowe zawsze jako „open”.
alter policy support_tickets_insert_own on public.support_tickets
  with check (user_id = (select auth.uid()) and status = 'open');

-- Preselekcje: jeden głos (1 pkt) na preselekcję, nie na własną, tylko przy
-- otwartych zgłoszeniach; wyniki cząstkowe widzi właściciel i organizatorzy.
drop policy preselection_votes_own_manage on public.preselection_votes;
drop policy preselection_votes_select_authenticated on public.preselection_votes;

create policy preselection_votes_select on public.preselection_votes
  for select to authenticated
  using (
    voter_user_id = (select auth.uid())
    or (select private.is_deputy_or_admin())
    or exists (
      select 1 from public.entries en
      join public.editions e on e.id = en.edition_id
      where en.id = preselection_votes.entry_id
        and (en.user_id = (select auth.uid()) or e.status <> 'submissions_open')
    )
  );

create policy preselection_votes_insert_own on public.preselection_votes
  for insert to authenticated
  with check (
    voter_user_id = (select auth.uid())
    and points = 1
    and exists (
      select 1
      from public.entries en
      join public.editions e on e.id = en.edition_id
      join public.entry_songs es on es.entry_id = en.id
      where en.id = preselection_votes.entry_id
        and es.id = preselection_votes.song_id
        and es.song_role <> 'backup'
        and en.selection_type = 'preselection'
        and en.status in ('submitted', 'accepted')
        and en.user_id <> (select auth.uid())
        and e.status = 'submissions_open'
    )
  );

create policy preselection_votes_delete_own on public.preselection_votes
  for delete to authenticated
  using (
    voter_user_id = (select auth.uid())
    and exists (
      select 1 from public.entries en
      join public.editions e on e.id = en.edition_id
      where en.id = preselection_votes.entry_id and e.status = 'submissions_open'
    )
  );

-- Ranking: tylko piosenki z tej samej edycji.
alter policy user_ranking_items_own_all on public.user_ranking_items
  using (exists (
    select 1 from public.user_rankings ur
    where ur.id = user_ranking_items.ranking_id and ur.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1
    from public.user_rankings ur
    join public.entry_songs es on es.id = user_ranking_items.song_id
    join public.entries en on en.id = es.entry_id
    where ur.id = user_ranking_items.ranking_id
      and ur.user_id = (select auth.uid())
      and en.edition_id = ur.edition_id
  ));

-- Głosy: własne zawsze; cudze po rozpoczęciu show danego etapu (kolejność
-- statusów enuma) lub po publikacji; admin zawsze.
drop policy votes_select_admin_or_published on public.votes;
drop policy vote_items_select_admin_or_published on public.vote_items;

create or replace function private.heat_votes_public(p_heat_id bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select h.results_published
        or e.status >= case when h.is_final then 'final_show'::public.edition_status_enum
                            else 'heats_show'::public.edition_status_enum end
    from public.heats h
    join public.editions e on e.id = h.edition_id
    where h.id = p_heat_id
  ), false);
$$;

create policy votes_select on public.votes
  for select to authenticated
  using (
    voter_user_id = (select auth.uid())
    or (select private.is_admin())
    or private.heat_votes_public(heat_id)
  );

create policy vote_items_select on public.vote_items
  for select to authenticated
  using (exists (
    select 1 from public.votes v
    where v.id = vote_items.vote_id
      and (v.voter_user_id = (select auth.uid())
           or (select private.is_admin())
           or private.heat_votes_public(v.heat_id))
  ));

-- Bukmacherka: typ tylko na zaakceptowane zgłoszenie tej edycji.
alter policy bookmaker_odds_insert_when_open on public.bookmaker_odds
  with check (
    voter_user_id = (select auth.uid())
    and is_locked = false
    and exists (select 1 from public.editions e where e.id = bookmaker_odds.edition_id and e.bookmaker_open and not e.bookmaker_published)
    and exists (select 1 from public.entries en where en.id = bookmaker_odds.entry_id and en.edition_id = bookmaker_odds.edition_id and en.status = 'accepted')
  );
alter policy bookmaker_odds_update_when_open on public.bookmaker_odds
  using (
    voter_user_id = (select auth.uid())
    and is_locked = false
    and exists (select 1 from public.editions e where e.id = bookmaker_odds.edition_id and e.bookmaker_open and not e.bookmaker_published)
  )
  with check (
    voter_user_id = (select auth.uid())
    and is_locked = false
    and exists (select 1 from public.editions e where e.id = bookmaker_odds.edition_id and e.bookmaker_open and not e.bookmaker_published)
    and exists (select 1 from public.entries en where en.id = bookmaker_odds.entry_id and en.edition_id = bookmaker_odds.edition_id and en.status = 'accepted')
  );

-- -----------------------------------------------------------------------------
-- 7. Funkcje RPC
-- -----------------------------------------------------------------------------
create or replace function public.complete_invited_registration(
  p_token text, p_user_id uuid, p_display_name text, p_country_id smallint
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_invite public.invites%rowtype;
  v_clean_name text := btrim(coalesce(p_display_name, ''));
  v_user_created timestamptz;
begin
  if v_clean_name = '' or char_length(v_clean_name) > 60 then
    raise exception 'Nick jest wymagany (maks. 60 znaków).';
  end if;

  -- Przy aktywnej sesji można dokończyć rejestrację tylko własnego konta.
  if (select auth.uid()) is not null and (select auth.uid()) <> p_user_id then
    raise exception 'Nie można dokończyć rejestracji innego konta.';
  end if;

  select u.created_at into v_user_created from auth.users u where u.id = p_user_id;
  if v_user_created is null then
    raise exception 'Nie znaleziono konta.';
  end if;
  -- Tylko świeżo założone, jeszcze niezarejestrowane konto (blokuje przejęcie
  -- istniejącego profilu cudzym tokenem).
  if v_user_created < now() - interval '1 hour'
     or exists (select 1 from public.invites i where i.used_by = p_user_id)
     or exists (select 1 from public.profiles p where p.id = p_user_id and (p.country_id is not null or p.role is not null)) then
    raise exception 'To konto zostało już zarejestrowane lub link wygasł — skontaktuj się z administratorem.';
  end if;

  select * into v_invite from public.invites i where i.token = p_token for update;
  if v_invite.id is null then
    raise exception 'Nieprawidłowe zaproszenie.';
  end if;
  if v_invite.used_at is not null then
    raise exception 'Zaproszenie zostało już użyte.';
  end if;
  if v_invite.expires_at <= now() then
    raise exception 'Zaproszenie wygasło.';
  end if;

  if not exists (select 1 from public.countries c where c.id = p_country_id) then
    raise exception 'Nieprawidłowy kraj.';
  end if;
  if exists (select 1 from public.profiles p where p.country_id = p_country_id and p.id <> p_user_id) then
    raise exception 'Wybrany kraj został już zajęty przez innego uczestnika.';
  end if;

  insert into public.profiles (id, display_name, country_id, role)
  values (p_user_id, v_clean_name, p_country_id, v_invite.role)
  on conflict (id) do update
    set display_name = excluded.display_name,
        country_id = excluded.country_id,
        role = excluded.role;

  update public.invites set used_at = now(), used_by = p_user_id where id = v_invite.id;
end;
$$;

create or replace function public.submit_vote_from_ranking(p_heat_id bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
  v_heat public.heats%rowtype;
  v_edition public.editions%rowtype;
  v_bucket public.vote_bucket_enum;
  v_competing boolean;
  v_ranking_id bigint;
  v_vote_id bigint;
  v_expected int;
  v_ranked int;
  v_rank int := 0;
  v_points int;
  v_item record;
begin
  if v_uid is null then
    raise exception 'Musisz być zalogowany, aby oddać głos.';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if v_profile.country_id is null then
    raise exception 'Konto nie ma przypisanego kraju.';
  end if;

  select * into v_heat from public.heats where id = p_heat_id;
  if v_heat.id is null then
    raise exception 'Nie znaleziono wskazanego heatu/finału.';
  end if;
  if not v_heat.voting_open then
    raise exception 'Głosowanie w tym etapie jest obecnie zamknięte.';
  end if;

  select * into v_edition from public.editions where id = v_heat.edition_id;
  if coalesce(v_profile.banned_until_edition_number >= v_edition.edition_number, false) then
    raise exception 'Ban DSQ obejmuje tę edycję — nie możesz głosować.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_heat_id::text, 0));
  if exists (select 1 from public.votes v where v.heat_id = p_heat_id and v.voter_user_id = v_uid) then
    raise exception 'Głos w tym etapie został już oddany i nie można go zmienić.';
  end if;

  -- Kategoria głosu wyliczana po stronie serwera (jak w UI).
  v_competing := exists (select 1 from private.heat_entries(p_heat_id) e where e.user_id = v_uid);
  v_bucket := case
    when v_heat.is_final and v_competing then 'final_jury'
    when v_heat.is_final then 'final_tele'
    when v_edition.host_user_id = v_uid then 'host_jury'
    when v_competing then 'heat_jury'
    else 'non_heat_voter'
  end;

  select ur.id into v_ranking_id
  from public.user_rankings ur
  where ur.user_id = v_uid
    and ur.edition_id = v_heat.edition_id
    and ur.heat_id = p_heat_id
    and ur.scope = case when v_heat.is_final then 'final'::public.ranking_scope_enum else 'heat'::public.ranking_scope_enum end;
  if v_ranking_id is null then
    raise exception 'Brak zapisanego rankingu dla tego głosowania.';
  end if;

  -- Ranking musi obejmować każdy startujący wpis poza własnym.
  select count(*) into v_expected from private.heat_entries(p_heat_id) e where e.user_id <> v_uid;
  select count(distinct en.id) into v_ranked
  from public.user_ranking_items uri
  join public.entry_songs es on es.id = uri.song_id
  join private.heat_entries(p_heat_id) en on en.id = es.entry_id
  where uri.ranking_id = v_ranking_id and en.user_id <> v_uid;
  if v_expected = 0 or v_ranked <> v_expected then
    raise exception 'Ranking jest niekompletny lub nieaktualny — zapisz go ponownie i spróbuj jeszcze raz.';
  end if;

  insert into public.votes (heat_id, voter_user_id, voter_country_id, vote_bucket)
  values (p_heat_id, v_uid, v_profile.country_id, v_bucket)
  returning id into v_vote_id;

  -- Własna piosenka jest pomijana, a kolejne pozycje przesuwają się w górę
  -- (tak samo jak w podglądzie punktów w UI).
  for v_item in
    select x.song_id, x.is_dsq
    from (
      select distinct on (en.id) uri.song_id, uri.position, en.is_dsq
      from public.user_ranking_items uri
      join public.entry_songs es on es.id = uri.song_id
      join private.heat_entries(p_heat_id) en on en.id = es.entry_id
      where uri.ranking_id = v_ranking_id and en.user_id <> v_uid
      order by en.id, uri.position
    ) x
    order by x.position
  loop
    v_rank := v_rank + 1;
    select hpr.points into v_points
    from public.heat_point_rules hpr
    where hpr.heat_id = p_heat_id and hpr.rank_position = v_rank;

    insert into public.vote_items (vote_id, song_id, rank_position, points_awarded, zeroed_by_dsq)
    values (
      v_vote_id, v_item.song_id, v_rank,
      case when v_item.is_dsq then 0 else coalesce(v_points, 0) end,
      v_item.is_dsq
    );
  end loop;

  return v_vote_id;
end;
$$;

create or replace function public.publish_edition_results(p_edition_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_number int;
begin
  if not (select private.is_deputy_or_admin()) then
    raise exception 'Brak uprawnień do publikacji wyników.';
  end if;

  update public.editions
  set status = 'results_published',
      results_published_at = coalesce(results_published_at, now())
  where id = p_edition_id
  returning edition_number into v_number;
  if v_number is null then
    raise exception 'Nie znaleziono edycji.';
  end if;

  update public.heats set results_published = true, voting_open = false where edition_id = p_edition_id;

  insert into public.discord_notifications (event_type, channel_key, payload, created_by)
  values ('results_published', 'results',
          jsonb_build_object('edition_id', p_edition_id, 'edition_number', v_number),
          (select auth.uid()));
end;
$$;

create or replace function public.get_published_odds(p_edition_id bigint)
returns table (
  market_type public.bookmaker_market_type_enum,
  entry_id bigint,
  avg_probability_pct numeric,
  votes_count bigint
)
language sql stable security definer set search_path = '' as $$
  select bo.market_type, bo.entry_id, round(avg(bo.probability_pct), 2), count(*)
  from public.bookmaker_odds bo
  join public.editions e on e.id = bo.edition_id
  where bo.edition_id = p_edition_id
    and e.bookmaker_published
    and (select auth.uid()) is not null
  group by bo.market_type, bo.entry_id;
$$;

-- Raporty statystyczne: zapytanie z stat_queries wykonywane z uprawnieniami
-- wywołującego (RLS), w trybie tylko do odczytu i z limitem czasu.
create or replace function public.run_stat_query(p_slug text)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  v_sql text;
  v_result jsonb;
begin
  select q.sql_query into v_sql from public.stat_queries q where q.slug = p_slug;
  if v_sql is null then
    raise exception 'Nie znaleziono raportu.';
  end if;
  v_sql := regexp_replace(btrim(v_sql), ';+\s*$', '');
  if v_sql ~ ';' then
    raise exception 'Raport może zawierać tylko jedno zapytanie SELECT.';
  end if;

  perform set_config('transaction_read_only', 'on', true);
  perform set_config('statement_timeout', '5s', true);
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (%s) t', v_sql) into v_result;
  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Uprawnienia do funkcji
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

-- Funkcje używane w politykach i strażnikach (wywoływane w kontekście użytkownika).
grant execute on function
  private.current_role(),
  private.is_admin(),
  private.is_deputy_or_admin(),
  private.is_moderator_plus(),
  private.is_technician_or_admin(),
  private.entry_open_for_owner(bigint),
  private.heat_votes_public(bigint)
to authenticated;

-- Rejestracja z zaproszenia (przed zalogowaniem).
grant execute on function
  public.validate_invite_token(text),
  public.get_available_countries(),
  public.complete_invited_registration(text, uuid, text, smallint)
to anon, authenticated;

grant execute on function
  public.submit_vote_from_ranking(bigint),
  public.close_bookmaker_and_publish(bigint),
  public.apply_dsq_for_missing_vote(bigint, uuid, text),
  public.publish_edition_results(bigint),
  public.get_published_odds(bigint),
  public.run_stat_query(text)
to authenticated;
