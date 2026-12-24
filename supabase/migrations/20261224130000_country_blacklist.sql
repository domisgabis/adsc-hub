-- Czarna lista krajów: zablokowanego kraju nie da się wybrać przy rejestracji.
-- Listą zarządza admin (istniejąca polityka countries_update_admin). Uczestnicy,
-- którzy już reprezentują kraj, nic nie tracą, a admin nadal może przypisać
-- dowolny kraj ręcznie w zarządzaniu użytkownikami.

alter table public.countries
  add column registration_blocked boolean not null default false;

comment on column public.countries.registration_blocked is
  'Czarna lista: kraju nie można wybrać podczas rejestracji.';

update public.countries set registration_blocked = true where code = 'IL';

create or replace function public.get_available_countries()
returns table(id smallint, code text, name text, flag_url text)
language sql
stable security definer
set search_path to ''
as $function$
  select c.id, c.code, c.name, c.flag_url
  from public.countries c
  where not c.registration_blocked
    and not exists (
      select 1
      from public.profiles p
      where p.country_id = c.id
    )
  order by c.name asc;
$function$;

-- Bez zmian poza sprawdzeniem czarnej listy: sama lista w formularzu nie wystarczy,
-- bo funkcję można wywołać bezpośrednio z dowolnym krajem.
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

  if (select auth.uid()) is not null and (select auth.uid()) <> p_user_id then
    raise exception 'Nie można dokończyć rejestracji innego konta.';
  end if;

  select u.created_at into v_user_created from auth.users u where u.id = p_user_id;
  if v_user_created is null then
    raise exception 'Nie znaleziono konta.';
  end if;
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
  if exists (select 1 from public.countries c where c.id = p_country_id and c.registration_blocked) then
    raise exception 'Tego kraju nie można wybrać podczas rejestracji.';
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

  delete from public.invites where id = v_invite.id;
end;
$function$;
