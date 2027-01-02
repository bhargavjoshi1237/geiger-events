-- Campaign app link
--
-- Campaigns made in Events are sent by Geiger Campaign, which also keeps its own unsubscribes. These two functions keep
-- both sides in step; app/e/m/campaigns/unsubscribe calls them for the Campaign server.
-- * message_optouts.source says who recorded an opt-out: null is this app, 'campaign' is Geiger Campaign.
-- * campaign_changes() takes over unsubscribes, bounces and complaints, and an unsubscribe that was taken back.
-- * campaign_stops() says which of these addresses must not be written to.
--
-- Owns (new): events.message_optouts.source, events.campaign_changes(), events.campaign_stops().

-- @up
create schema if not exists events;

alter table events.message_optouts add column if not exists source text;

-- p_changes: [{ "email": "a@b.co", "change": "unsubscribed" | "resubscribed" | "bounced" | "complained" }]
-- -> how many were understood. Safe to receive twice.
create or replace function events.campaign_changes(p_project uuid, p_changes jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item record;
  v_done integer := 0;
begin
  for v_item in
    select lower(btrim(c ->> 'email')) as address, c ->> 'change' as change
      from jsonb_array_elements(p_changes) c
     where coalesce(btrim(c ->> 'email'), '') <> ''
  loop
    if v_item.change in ('unsubscribed', 'bounced', 'complained') then
      insert into events.message_optouts as o (project_id, channel, address, reason, source)
      values (p_project, 'email', v_item.address, v_item.change, 'campaign')
      -- A bounce or complaint says more than an unsubscribe, and can't be taken back from a page.
      on conflict (project_id, channel, address) do update
        set reason = excluded.reason
        where o.reason in ('unsubscribed', 'stopped') and excluded.reason in ('bounced', 'complained');
      if v_item.change in ('unsubscribed', 'complained') then
        update events.contacts c set consent_email = false, consent_updated_at = now()
         where c.project_id = p_project and lower(btrim(c.email)) = v_item.address and c.consent_email;
      end if;
      v_done := v_done + 1;
    elsif v_item.change = 'resubscribed' then
      delete from events.message_optouts o
       where o.project_id = p_project and o.channel = 'email' and o.address = v_item.address and o.reason in ('unsubscribed', 'stopped');
      v_done := v_done + 1;
    end if;
  end loop;
  return v_done;
end;
$$;
revoke all on function events.campaign_changes(uuid, jsonb) from public, anon, authenticated;
grant execute on function events.campaign_changes(uuid, jsonb) to service_role;

-- Anyone blocked on one of their contact cards counts as blocked, as in lib/messaging/people.js.
create or replace function events.campaign_stops(p_project uuid, p_addresses text[])
returns table (address text, reason text, source text)
language sql
stable
security definer
set search_path = ''
as $$
  with wanted as (
    select distinct lower(btrim(a)) as address from unnest(p_addresses) a where coalesce(btrim(a), '') <> ''
  ), blocked as (
    select distinct lower(btrim(c.email)) as address
      from events.contacts c
     where c.project_id = p_project and c.blocked and c.deleted_at is null and c.email is not null
  )
  select w.address, coalesce(o.reason, 'blocked'), o.source
    from wanted w
    left join events.message_optouts o on o.project_id = p_project and o.channel = 'email' and o.address = w.address
    left join blocked b on b.address = w.address
   where o.id is not null or b.address is not null;
$$;
revoke all on function events.campaign_stops(uuid, text[]) from public, anon, authenticated;
grant execute on function events.campaign_stops(uuid, text[]) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.campaign_stops(uuid, text[]);
drop function if exists events.campaign_changes(uuid, jsonb);
alter table events.message_optouts drop column if exists source;
notify pgrst, 'reload schema';
