-- The buttons added to an event page for its call for papers and its rooms read like every other button: Submit A Talk, Watch Online.
-- @up
do $$
declare
  v_def text := pg_get_functiondef('events.conference_page_extras(events.events, jsonb)'::regprocedure);
begin
  if position('''Submit a talk''' in v_def) = 0 or position('''Watch online''' in v_def) = 0 then raise exception 'events.conference_page_extras has changed: its button labels were not found'; end if;
  execute replace(replace(v_def, '''Submit a talk''', '''Submit A Talk'''), '''Watch online''', '''Watch Online''');
end;
$$;
notify pgrst, 'reload schema';

-- @down
do $$
declare
  v_def text := pg_get_functiondef('events.conference_page_extras(events.events, jsonb)'::regprocedure);
begin
  execute replace(replace(v_def, '''Submit A Talk''', '''Submit a talk'''), '''Watch Online''', '''Watch online''');
end;
$$;
notify pgrst, 'reload schema';
