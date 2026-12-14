-- 1) Ban bezterminowy, 2) reset hasła użytkownika przez administratora,
-- 3) zaproszenia usuwane po wykorzystaniu (bez historii wykorzystanych).

-- 1) Ban bezterminowy ---------------------------------------------------------
alter table public.profiles add column if not exists ban_permanent boolean not null default false;
comment on column public.profiles.ban_permanent is
  'Ban bezterminowy nadany przez administratora (niezależny od banned_until_edition_number).';

create or replace function private.is_banned_for(p_user_id uuid, p_edition_number int)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select p.ban_permanent or coalesce(p.banned_until_edition_number >= p_edition_number, false)
    from public.profiles p where p.id = p_user_id
  ), false);
$function$;
revoke all on function private.is_banned_for(uuid, int) from public, anon;

create or replace function private.guard_profiles()
returns trigger
language plpgsql
set search_path to ''
as $function$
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
     or new.ban_permanent is distinct from old.ban_permanent
     or new.ban_reason is distinct from old.ban_reason
     or new.created_at is distinct from old.created_at then
    raise exception 'Możesz zmienić tylko nick i ustawienia powiadomień.' using errcode = '42501';
  end if;
  return new;
end;
$function$;

create or replace function private.entry_open_for_owner(p_entry_id bigint)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select coalesce((
    select e.status = 'submissions_open'
       and (e.submissions_opens_at is null or now() >= e.submissions_opens_at)
       and (e.submissions_closes_at is null or now() <= e.submissions_closes_at)
       and en.status in ('draft', 'submitted', 'withdrawn')
       and not private.is_banned_for(en.user_id, e.edition_number)
    from public.entries en
    join public.editions e on e.id = en.edition_id
    where en.id = p_entry_id
  ), false);
$function$;

create or replace function private.guard_entries()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_edition public.editions%rowtype;
  v_profile public.profiles%rowtype;
begin
  if current_user not in ('authenticated', 'anon') or (select private.is_deputy_or_admin()) then
    return new;
  end if;

  if tg_op = 'UPDATE' and (new.edition_id <> old.edition_id or new.user_id is distinct from old.user_id) then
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
  if private.is_banned_for(v_uid, v_edition.edition_number) then
    raise exception 'Ban obejmuje tę edycję.' using errcode = '42501';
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
    new.is_dnf := false;
    new.dsq_stage := 'heat';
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
    new.is_dnf := old.is_dnf;
    new.dsq_stage := old.dsq_stage;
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
$function$;

create or replace function public.submit_vote_from_ranking(p_heat_id bigint)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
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
  if private.is_banned_for(v_uid, v_edition.edition_number) then
    raise exception 'Ban obejmuje tę edycję — nie możesz głosować.';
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
$function$;

-- 2) Reset hasła przez administratora ----------------------------------------
-- Generuje nowe losowe hasło, ustawia je na koncie i wylogowuje wszystkie
-- sesje użytkownika. Zwraca e-mail (login) i nowe hasło do przekazania.
create or replace function public.admin_reset_user_password(p_user_id uuid)
returns table(email text, password text)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(12);
  v_password text := '';
  v_email text;
  i int;
begin
  if not (select private.is_admin()) then
    raise exception 'Tylko administrator może resetować dane logowania.' using errcode = '42501';
  end if;

  select u.email into v_email from auth.users u where u.id = p_user_id;
  if v_email is null then
    raise exception 'Nie znaleziono konta użytkownika.';
  end if;

  for i in 0 .. 11 loop
    v_password := v_password || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
  end loop;

  update auth.users
     set encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;

  delete from auth.sessions s where s.user_id = p_user_id;
  delete from auth.refresh_tokens r where r.user_id = p_user_id::text;

  return query select v_email, v_password;
end;
$function$;
revoke all on function public.admin_reset_user_password(uuid) from public, anon;
grant execute on function public.admin_reset_user_password(uuid) to authenticated;

-- 3) Zaproszenia: wykorzystane są usuwane, bez historii ------------------------
create or replace function public.validate_invite_token(p_token text)
returns table(valid boolean, reason text, role public.system_role_enum, expires_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_invite public.invites%rowtype;
begin
  select * into v_invite from public.invites i where i.token = p_token;

  if v_invite.id is null then
    return query select false, 'Nieprawidłowy lub już wykorzystany token zaproszenia.'::text, null::public.system_role_enum, null::timestamptz;
    return;
  end if;

  if v_invite.expires_at <= now() then
    return query select false, 'To zaproszenie wygasło.'::text, null::public.system_role_enum, v_invite.expires_at;
    return;
  end if;

  return query select true, null::text, v_invite.role, v_invite.expires_at;
end;
$function$;

create or replace function public.complete_invited_registration(p_token text, p_user_id uuid, p_display_name text, p_country_id smallint)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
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
     or exists (select 1 from public.profiles p where p.id = p_user_id and (p.country_id is not null or p.role is not null)) then
    raise exception 'To konto zostało już zarejestrowane lub link wygasł — skontaktuj się z administratorem.';
  end if;

  select * into v_invite from public.invites i where i.token = p_token for update;
  if v_invite.id is null then
    raise exception 'Nieprawidłowe lub już wykorzystane zaproszenie.';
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

  -- Zaproszenie jest jednorazowe: po użyciu znika z systemu.
  delete from public.invites where id = v_invite.id;
end;
$function$;

delete from public.invites where used_at is not null;
alter table public.invites drop column if exists used_at;
alter table public.invites drop column if exists used_by;
