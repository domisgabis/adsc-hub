-- run_stat_query zwracało jsonb, który sortuje klucze obiektów — tabela na stronie
-- Statystyki pokazywała kolumny w złej kolejności. json zachowuje kolejność kolumn
-- z zapytania. Ciało funkcji bez zmian (tylko odczyt, limit 5 s, RLS oglądającego).
drop function if exists public.run_stat_query(text);

create function public.run_stat_query(p_slug text)
returns json
language plpgsql
set search_path to 'public'
as $$
declare
  v_sql text;
  v_result json;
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
  execute format('select coalesce(json_agg(t), ''[]''::json) from (%s) t', v_sql) into v_result;
  return v_result;
end;
$$;

revoke all on function public.run_stat_query(text) from public, anon;
grant execute on function public.run_stat_query(text) to authenticated;
