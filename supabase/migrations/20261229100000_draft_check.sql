-- @up
-- Check Your Draft: a draft made from a past event or by AI can't go public while its checklist has open items.
-- Also stamps when any event first left Draft, so drafting time can be measured.

create or replace function events.guard_draft_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_check jsonb;
  v_items jsonb;
begin
  if coalesce(old.status, 'Draft') <> 'Draft' or new.status in ('Draft', 'Ended', 'Cancelled') then
    return new;
  end if;
  if jsonb_typeof(new.metadata) is distinct from 'object' then
    return new;
  end if;

  v_check := new.metadata -> 'draftCheck';
  v_items := case when jsonb_typeof(v_check -> 'items') = 'array' then v_check -> 'items' else '[]'::jsonb end;

  if jsonb_typeof(v_check) = 'object' and (
    v_check ->> 'final' is distinct from 'done'
    or exists (
      select 1 from jsonb_array_elements(v_items) as item
      where item ->> 'state' = 'open' and item -> 'blocking' = 'true'::jsonb
    )
  ) then
    raise exception 'Finish Check Your Draft on the dashboard before publishing this event.' using errcode = 'DC001';
  end if;

  if not new.metadata ? 'firstPublished' then
    new.metadata := new.metadata || jsonb_build_object('firstPublished', jsonb_build_object(
      'at', now(),
      'corrected', (
        select count(*) from jsonb_array_elements(v_items) as item
        where item -> 'changed' = 'true'::jsonb and item ->> 'mark' <> 'needed'
      )
    ));
  end if;
  return new;
end;
$$;
revoke all on function events.guard_draft_check() from public, anon, authenticated;

drop trigger if exists events_draft_check on events.events;
create trigger events_draft_check before update of status on events.events
  for each row execute function events.guard_draft_check();

-- @down
drop trigger if exists events_draft_check on events.events;
drop function if exists events.guard_draft_check();
