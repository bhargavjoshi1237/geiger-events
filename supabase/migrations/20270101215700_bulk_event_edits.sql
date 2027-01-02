-- Bulk edits: one change saved across many events. Push this before deploying the app.
-- @up
-- Each event is saved whole or not at all, and only while the values it replaces are still the ones the organiser saw.
-- p_edits: [{ id, columns, settings, seenColumns, seenSettings }]. A setting saved as null is removed. Returns [{ id, status, event }],
-- status being ok, changed (somebody edited it meanwhile), denied, gone or failed. events.guard_event_write still checks editing and publishing.
create or replace function events.bulk_edit_events(p_edits jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_edit jsonb;
  v_id uuid;
  v_row events.events%rowtype;
  v_cols jsonb;
  v_set jsonb;
  v_status text;
  v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to edit events.' using errcode = '42501'; end if;
  if jsonb_typeof(p_edits) is distinct from 'array' or jsonb_array_length(p_edits) > 200 then
    raise exception 'Send a list of up to 200 events.' using errcode = '22023';
  end if;

  -- One order for everybody, so two bulk edits never wait for each other.
  for v_edit in select e.val from jsonb_array_elements(p_edits) e(val) order by e.val->>'id' loop
    v_id := (v_edit->>'id')::uuid;
    v_cols := coalesce(v_edit->'columns', '{}'::jsonb);
    v_set := coalesce(v_edit->'settings', '{}'::jsonb);
    v_status := 'ok';
    if exists (select 1 from jsonb_object_keys(v_cols) k where k not in ('status', 'visibility', 'is_listable', 'event_date', 'event_time')) then
      raise exception 'That field can''t be changed in bulk.' using errcode = '22023';
    end if;
    if v_set ?| array['ticketSold', 'slotsSold', 'releaseSoldOutAt'] then
      raise exception 'Sales counters can''t be edited.' using errcode = '22023';
    end if;

    if not (events.event_allows(v_id, 'events.event.edit') or events.event_allows(v_id, 'events.event.publish')) then
      v_status := 'denied';
    else
      select * into v_row from events.events where id = v_id and deleted_at is null for update;
      if not found then
        v_status := 'gone';
      elsif exists (select 1 from jsonb_object_keys(v_cols) k
              where coalesce(to_jsonb(v_row)->k, 'null'::jsonb) is distinct from coalesce(v_edit->'seenColumns'->k, 'null'::jsonb))
         or exists (select 1 from jsonb_object_keys(v_set) k
              where coalesce(v_row.metadata->k, 'null'::jsonb) is distinct from coalesce(v_edit->'seenSettings'->k, 'null'::jsonb)) then
        v_status := 'changed';
      else
        begin
          update events.events e set
              status = case when v_cols ? 'status' then v_cols->>'status' else e.status end,
              visibility = case when v_cols ? 'visibility' then v_cols->>'visibility' else e.visibility end,
              is_listable = case when v_cols ? 'is_listable' then (v_cols->>'is_listable')::boolean else e.is_listable end,
              event_date = case when v_cols ? 'event_date' then (v_cols->>'event_date')::date else e.event_date end,
              event_time = case when v_cols ? 'event_time' then v_cols->>'event_time' else e.event_time end,
              metadata = (coalesce(e.metadata, '{}'::jsonb) || v_set)
                - array(select s.key from jsonb_each(v_set) s where jsonb_typeof(s.value) = 'null')
            where e.id = v_id
            returning * into v_row;
        exception
          when insufficient_privilege then v_status := 'denied';
          when others then
            raise warning '[bulk_edit_events] % skipped: %', v_id, sqlerrm;
            v_status := 'failed';
        end;
      end if;
    end if;
    v_out := v_out || jsonb_build_object('id', v_id, 'status', v_status, 'event', case when v_status = 'ok' then to_jsonb(v_row) end);
  end loop;
  return v_out;
end;
$$;
revoke all on function events.bulk_edit_events(jsonb) from public, anon;
grant execute on function events.bulk_edit_events(jsonb) to authenticated;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.bulk_edit_events(jsonb);
notify pgrst, 'reload schema';
