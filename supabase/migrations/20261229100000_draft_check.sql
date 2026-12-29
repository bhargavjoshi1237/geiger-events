-- @up
-- Check Your Draft: a draft made from a past event or by AI can't leave Draft while its checklist has open items or its final look is out of date.
-- Also stamps when any event first went public, so drafting time can be measured.

create or replace function events.guard_draft_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c_blocking constant jsonpath := '$.draftCheck.items[*] ? (@.blocking == true).id';
  -- On insert there is no old row, which counts as Draft.
  v_from_draft boolean := coalesce(old.status, 'Draft') = 'Draft';
  v_has_check boolean;
  v_open boolean := false;
begin
  -- Once an event has left Draft its checklist is history and never holds up a change.
  if not v_from_draft then
    return new;
  end if;
  v_has_check := coalesce(jsonb_typeof(new.metadata -> 'draftCheck') = 'object', false);

  -- A draft keeps its checklist: no write may drop it or take a blocking item out of it.
  if jsonb_typeof(old.metadata -> 'draftCheck') = 'object' then
    v_open := not v_has_check
      or not jsonb_path_query_array(new.metadata, c_blocking) @> jsonb_path_query_array(old.metadata, c_blocking);
  end if;

  if v_has_check and new.status <> 'Draft' then
    v_open := v_open
      or new.metadata #>> '{draftCheck,final}' is distinct from 'done'
      or jsonb_path_exists(new.metadata, '$.draftCheck.items[*] ? (@.blocking == true && @.state == "open")')
      -- The same values as factsOf() in lib/events/draft_check.js.
      or new.metadata #> '{draftCheck,confirmed}' is distinct from jsonb_build_object(
        'date', new.event_date,
        'time', nullif(new.event_time, ''),
        'timezone', new.timezone,
        'venue', nullif(new.venue, ''),
        'currency', lower(coalesce(nullif(new.metadata #>> '{payments,currency}', ''), 'usd')),
        'prices', jsonb_path_query_array(new.metadata, '$.tickets[*].price')
      );
  end if;

  if v_open then
    raise exception 'Finish Check Your Draft on the dashboard before publishing this event.' using errcode = 'DC001';
  end if;

  -- An event with sales was public before this stamp existed, so its first time is unknown.
  if tg_op = 'UPDATE' and new.status not in ('Draft', 'Ended', 'Cancelled') and new.sold = 0
    and jsonb_typeof(new.metadata) = 'object' and not new.metadata ? 'firstPublished' then
    new.metadata := new.metadata || jsonb_build_object('firstPublished', jsonb_build_object(
      'at', now(),
      'corrected', jsonb_array_length(jsonb_path_query_array(new.metadata, '$.draftCheck.items[*] ? (@.changed == true && @.mark != "needed")'))
    ));
  end if;
  return new;
end;
$$;
revoke all on function events.guard_draft_check() from public, anon, authenticated;

drop trigger if exists events_draft_check on events.events;
create trigger events_draft_check before insert or update of status, metadata on events.events
  for each row execute function events.guard_draft_check();

-- @down
drop trigger if exists events_draft_check on events.events;
drop function if exists events.guard_draft_check();
