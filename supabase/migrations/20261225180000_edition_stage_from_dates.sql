-- Etap edycji wynika z harmonogramu: jest nim ostatni kamień milowy, którego
-- data minęła. Kolumna editions.status zostaje (korzystają z niej uprawnienia
-- i widoki), ale ustawia ją wyłącznie trigger; co minutę robi to też pg_cron.
-- Etapy heats_draw i final_draw nie mają kamieni milowych — nie są już używane.

create or replace function private.edition_stage(e public.editions, p_now timestamptz)
returns public.edition_status_enum
language sql immutable set search_path = '' as $$
  select case
    when e.results_published_at   <= p_now then 'results_published'
    when e.final_show_at          <= p_now then 'final_show'
    when e.final_voting_closes_at <= p_now then 'final_closed'
    when e.final_voting_opens_at  <= p_now then 'final_voting'
    when e.heats_show_at          <= p_now then 'heats_show'
    when e.heats_voting_closes_at <= p_now then 'heats_closed'
    when e.heats_voting_opens_at  <= p_now then 'heats_voting'
    when e.submissions_closes_at  <= p_now then 'submissions_review'
    when e.submissions_opens_at   <= p_now then 'submissions_open'
    else 'draft'
  end::public.edition_status_enum;
$$;

create or replace function private.set_edition_stage()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.status := private.edition_stage(new, now());
  return new;
end;
$$;

create trigger trg_set_edition_stage before insert or update on public.editions
  for each row execute function private.set_edition_stage();

-- Skutki zmiany etapu: głosowanie otwiera się i zamyka samo, a zamknięcie
-- edycji publikuje wyniki i dodaje powiadomienie Discord.
create or replace function private.apply_edition_stage()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.heats h
  set voting_open = (new.status = case when h.is_final then 'final_voting' else 'heats_voting' end::public.edition_status_enum),
      results_published = h.results_published or new.status = 'results_published'
  where h.edition_id = new.id;

  if new.status = 'results_published' then
    insert into public.discord_notifications (event_type, channel_key, payload, created_by)
    values ('results_published', 'results',
            jsonb_build_object('edition_id', new.id, 'edition_number', new.edition_number),
            (select auth.uid()));
  end if;
  return null;
end;
$$;

create trigger trg_apply_edition_stage after update on public.editions
  for each row when (old.status is distinct from new.status)
  execute function private.apply_edition_stage();

-- Publikacja wcześniej niż w planie: wystarczy ustawić datę, resztę robią triggery.
create or replace function public.publish_edition_results(p_edition_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_deputy_or_admin()) then
    raise exception 'Brak uprawnień do publikacji wyników.';
  end if;
  update public.editions
  set results_published_at = least(coalesce(results_published_at, now()), now())
  where id = p_edition_id;
  if not found then
    raise exception 'Nie znaleziono edycji.';
  end if;
end;
$$;

-- „Przejdź do następnego etapu”: data kolejnego kamienia milowego = teraz.
-- p_expected chroni przed przeskoczeniem etapu, gdy strona admina jest nieaktualna.
create or replace function public.advance_edition_stage(p_edition_id bigint, p_expected text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_e public.editions%rowtype;
  v_next text;
begin
  if not (select private.is_admin()) then
    raise exception 'Etap edycji może zmienić tylko admin.' using errcode = '42501';
  end if;
  select * into v_e from public.editions where id = p_edition_id for update;
  if v_e.id is null then
    raise exception 'Nie znaleziono edycji.';
  end if;

  v_next := case private.edition_stage(v_e, now())
    when 'draft' then 'submissions_opens_at'
    when 'submissions_open' then 'submissions_closes_at'
    when 'submissions_review' then 'heats_voting_opens_at'
    when 'heats_voting' then 'heats_voting_closes_at'
    when 'heats_closed' then 'heats_show_at'
    when 'heats_show' then 'final_voting_opens_at'
    when 'final_voting' then 'final_voting_closes_at'
    when 'final_closed' then 'final_show_at'
    when 'final_show' then 'results_published_at'
  end;
  if v_next is null then
    raise exception 'Edycja jest już zakończona.';
  end if;
  if v_next is distinct from p_expected then
    raise exception 'Etap edycji zmienił się w międzyczasie — odśwież stronę i spróbuj ponownie.';
  end if;

  execute format('update public.editions set %I = now() where id = $1', v_next) using p_edition_id;
end;
$$;

revoke all on function public.advance_edition_stage(bigint, text) from public, anon;
grant execute on function public.advance_edition_stage(bigint, text) to authenticated;

-- Upływ czasu: co minutę przestawiamy edycje, których etap się zmienił.
create or replace function private.sync_edition_stages()
returns void language sql security definer set search_path = '' as $$
  update public.editions e
  set status = private.edition_stage(e, now())
  where e.status is distinct from private.edition_stage(e, now());
$$;

revoke all on function private.edition_stage(public.editions, timestamptz) from public, anon, authenticated;
revoke all on function private.set_edition_stage() from public, anon, authenticated;
revoke all on function private.apply_edition_stage() from public, anon, authenticated;
revoke all on function private.sync_edition_stages() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('edition-stages', '* * * * *', 'select private.sync_edition_stages()');
-- Historia uruchomień pg_cron nie czyści się sama.
select cron.schedule('cron-history-cleanup', '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

notify pgrst, 'reload schema';
