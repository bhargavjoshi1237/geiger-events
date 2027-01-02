-- @up
-- Tells the organizer about each new sponsor enquiry once. Enquiries that were there before this don't send anything.
alter table events.sponsor_enquiries add column if not exists told_at timestamptz;
alter table events.sponsor_enquiries add column if not exists tell_after timestamptz not null default now();
alter table events.sponsor_enquiries add column if not exists tell_tries integer not null default 0;
update events.sponsor_enquiries set told_at = created_at where told_at is null;
create index if not exists sponsor_enquiries_untold_idx on events.sponsor_enquiries (tell_after) where told_at is null and deleted_at is null;

-- Hands out enquiries nobody was told about yet. A row that couldn't be told comes back ten minutes later, up to five times.
create or replace function events.claim_sponsor_enquiries(p_limit integer default 20)
returns setof events.sponsor_enquiries
language sql volatile security definer set search_path = ''
as $$
  update events.sponsor_enquiries q set tell_after = now() + interval '10 minutes', tell_tries = q.tell_tries + 1
   where q.id in (select x.id from events.sponsor_enquiries x
                   where x.told_at is null and x.deleted_at is null and x.status = 'new' and x.tell_after <= now() and x.tell_tries < 5
                   order by x.tell_after limit greatest(1, least(coalesce(p_limit, 20), 100)) for update skip locked)
  returning q.*;
$$;
revoke all on function events.claim_sponsor_enquiries(integer) from public, anon, authenticated;
grant execute on function events.claim_sponsor_enquiries(integer) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.claim_sponsor_enquiries(integer);
drop index if exists events.sponsor_enquiries_untold_idx;
alter table events.sponsor_enquiries drop column if exists tell_tries;
alter table events.sponsor_enquiries drop column if exists tell_after;
alter table events.sponsor_enquiries drop column if exists told_at;
notify pgrst, 'reload schema';
