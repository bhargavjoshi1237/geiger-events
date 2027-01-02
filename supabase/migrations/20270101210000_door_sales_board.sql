-- Door sales that can't be recorded twice, and the live arrivals board behind Real-time Attendance.
-- @up

-- A till that sends the same sale again gets the first one back. Card sales carry no sale id: their payment is already unique.
create unique index if not exists event_orders_door_sale_once on events.event_orders ((metadata -> 'door' ->> 'sale')) where metadata -> 'door' ->> 'sale' is not null;

-- Every event with who is expected, who has arrived, who is inside now, and the split by gate and session.
create or replace function events.checkin_board(p_project uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, null, 'events.check_in.view');
  v_out jsonb;
begin
  with people as materialized (select * from events.report_people(p_project, v_ids)),
  per_event as (
    select p.event_id, coalesce(sum(p.party) filter (where p.kind <> 'extra'), 0) as expected, coalesce(sum(p.arrived) filter (where p.kind <> 'extra'), 0) as came, coalesce(sum(p.arrived), 0) as arrived
      from people p group by p.event_id),
  gates as (
    select g.event_id, jsonb_agg(jsonb_build_object('name', g.gate, 'people', g.people) order by g.people desc, g.gate) as list from (
      select p.event_id, p.gate, sum(p.arrived) as people from people p where p.arrived > 0 and coalesce(p.gate, '') <> '' group by p.event_id, p.gate) g group by g.event_id),
  scans as (
    select distinct on (a.event_id, a.session_id, coalesce(a.order_id, a.registration_id)::text, coalesce(a.metadata ->> 'holder', ''), case when a.order_id is null and a.registration_id is null then a.id end)
           a.event_id, a.session_id, a.status, greatest(1, coalesce(a.party_size, 1)) as party
      from events.checkin_attendance a
     where a.project_id = p_project and a.deleted_at is null and a.session_id is not null and a.status in ('in', 'out') and (v_ids is null or a.event_id = any (v_ids))
     order by a.event_id, a.session_id, coalesce(a.order_id, a.registration_id)::text, coalesce(a.metadata ->> 'holder', ''), case when a.order_id is null and a.registration_id is null then a.id end, a.checked_in_at desc, a.created_at desc),
  rooms as (
    select s.event_id, jsonb_agg(jsonb_build_object('id', s.session_id, 'people', s.people) order by s.people desc, s.session_id) as list from (
      select event_id, session_id, sum(party) as people from scans where status = 'in' group by event_id, session_id) s group by s.event_id)
  select jsonb_build_object('at', now(), 'events', coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'expected', coalesce(p.expected, 0), 'came', coalesce(p.came, 0), 'arrived', coalesce(p.arrived, 0),
      'inside', case when coalesce(p.arrived, 0) > 0 then events.report_inside(e.id) else 0 end,
      'gates', coalesce(g.list, '[]'::jsonb), 'sessions', coalesce(r.list, '[]'::jsonb))), '[]'::jsonb))
    into v_out
    from events.events e left join per_event p on p.event_id = e.id left join gates g on g.event_id = e.id left join rooms r on r.event_id = e.id
   where e.project_id = p_project and e.deleted_at is null and (v_ids is null or e.id = any (v_ids));
  return v_out;
end;
$$;
revoke all on function events.checkin_board(uuid) from public, anon;
grant execute on function events.checkin_board(uuid) to authenticated, service_role;
notify pgrst, 'reload schema';

-- @down
drop function if exists events.checkin_board(uuid);
drop index if exists events.event_orders_door_sale_once;
notify pgrst, 'reload schema';
