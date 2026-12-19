-- Nazewnictwo: „preselekcje” (zawsze liczba mnoga) i „kandydaci” (rodzaj męski)
-- w komunikatach funkcji. Podmienia tylko teksty — logika bez zmian.
do $$
declare
  v_fn record;
  v_def text;
  v_reps text[][] := array[
    ['Dokładnie jedna kandydatka musi zająć 1. miejsce', 'Dokładnie jeden kandydat musi zająć 1. miejsce'],
    ['Można zamknąć tylko zaakceptowaną preselekcję.', 'Można zamknąć tylko zaakceptowane preselekcje.'],
    ['Preselekcja jest już zamknięta', 'Preselekcje są już zamknięte'],
    ['Preselekcja wymaga co najmniej dwóch kandydatek.', 'Preselekcje wymagają co najmniej dwóch kandydatów.'],
    ['Każda kandydatka musi mieć miejsce.', 'Każdy kandydat musi mieć miejsce.'],
    ['dla zaakceptowanej preselekcji', 'dla zaakceptowanych preselekcji'],
    ['w tej preselekcji', 'w tych preselekcjach'],
    ['rankingu tej preselekcji', 'rankingu tych preselekcji'],
    ['Ta preselekcja nie jest głosowana w hubie.', 'Te preselekcje nie są głosowane w hubie.'],
    ['Zwycięzca tej preselekcji', 'Zwycięzca tych preselekcji'],
    ['Kandydatki dostają piosenki', 'Kandydaci dostają piosenki']
  ];
  i int;
begin
  for v_fn in
    select p.oid
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('close_preselection', 'review_submission', 'set_preselection_deadline', 'set_preselection_mode',
                        'submit_preselection_vote_from_ranking', 'submit_preselection_winner')
  loop
    v_def := pg_get_functiondef(v_fn.oid);
    for i in 1 .. array_length(v_reps, 1) loop
      v_def := replace(v_def, v_reps[i][1], v_reps[i][2]);
    end loop;
    execute v_def;
  end loop;
end $$;
