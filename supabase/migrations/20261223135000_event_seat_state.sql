-- @up
-- Who has each seat at an event, in one read that checks project access once instead of on every seat, section and order.
-- An arena timed out the other way. The app works before and after this; until it's pushed, big events may fail to load their seats.
create or replace function events.event_seat_state(p_event uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform events.require_project_access((select e.project_id from events.events e where e.id = p_event));
  return (
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', a.id,
      'event_id', a.event_id,
      'seat_id', a.seat_id,
      'order_id', a.order_id,
      'attendee_name', a.attendee_name,
      'attendee_email', a.attendee_email,
      'ticket_id', a.ticket_id,
      'price', a.price,
      'status', a.status,
      'hold_id', a.hold_id,
      'note', a.note,
      'created_at', a.created_at,
      'seat', jsonb_build_object('row_label', s.row_label, 'seat_label', s.seat_label, 'section', jsonb_build_object('name', c.name)),
      'order', case when o.id is not null then jsonb_build_object(
        'buyer_name', o.buyer_name, 'buyer_email', o.buyer_email, 'ticket_name', o.ticket_name,
        'quantity', o.quantity, 'total', o.total, 'status', o.status) end
    ))), '[]'::jsonb)
    from events.seat_assignments a
    join events.seats s on s.id = a.seat_id
    join events.seat_map_sections c on c.id = s.section_id
    left join events.event_orders o on o.id = a.order_id
    where a.event_id = p_event and a.released_at is null
  );
end;
$$;
revoke all on function events.event_seat_state(uuid) from public, anon;
grant execute on function events.event_seat_state(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.event_seat_state(uuid);
notify pgrst, 'reload schema';
