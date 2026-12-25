-- Kamienie milowe w harmonogramie edycji: terminy show z wynikami heatów
-- i finału. Planowane zamknięcie edycji i publikację wyników trzyma istniejąca
-- kolumna results_published_at (do tej pory uzupełniana dopiero przy publikacji).

alter table public.editions
  add column heats_show_at timestamptz,
  add column final_show_at timestamptz;

-- results_published_at może być teraz planem na przyszłość: publikacja przed
-- terminem zapisuje faktyczną datę, a data z przeszłości zostaje bez zmian.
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
      results_published_at = least(coalesce(results_published_at, now()), now())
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

notify pgrst, 'reload schema';
