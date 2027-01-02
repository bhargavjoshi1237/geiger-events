-- @up
-- Real sending for campaigns, sequences, workflows, announcements and follower news.
-- * message_sends holds one row per person per message: queued, sent, failed or skipped, with the reason.
-- * message_optouts is who must not get marketing on a channel. claim_messages checks it again right before a send.
-- * campaigns gets an audience and a schedule. A browser can edit a draft, but only the server can start one or write its numbers.
-- * Campaigns already marked "sent" were never sent by the app. Their rows stay as they are; expanded_at is empty on them.

create table if not exists events.message_sends (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  event_id uuid,
  source text not null check (source in ('campaign', 'sequence', 'workflow', 'announcement', 'follow')),
  source_id uuid not null,
  step text not null default '',
  variant text not null default '',
  channel text not null check (channel in ('email', 'sms', 'whatsapp', 'push')),
  contact_id uuid,
  name text not null default '',
  address text not null default '',
  dedupe_key text not null,
  -- Only for messages whose source keeps no copy; a campaign's text is on the campaign.
  content jsonb,
  -- The addresses behind the message's tracked links, by position.
  links jsonb not null default '[]'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  reason text,
  attempts integer not null default 0,
  send_after timestamptz not null default now(),
  lease_until timestamptz,
  provider_id text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  unsubscribed_at timestamptz,
  response text check (response in ('yes', 'no', 'maybe')),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists events_message_sends_dedupe_idx on events.message_sends (dedupe_key);
create index if not exists events_message_sends_source_idx on events.message_sends (source, source_id, status);
create index if not exists events_message_sends_project_idx on events.message_sends (project_id, created_at desc);
create index if not exists events_message_sends_due_idx on events.message_sends (project_id, channel, send_after) where status in ('queued', 'sending');
create index if not exists events_message_sends_sent_idx on events.message_sends (project_id, channel, sent_at) where sent_at is not null;
create index if not exists events_message_sends_provider_idx on events.message_sends (provider_id) where provider_id is not null;

alter table events.message_sends enable row level security;
drop policy if exists message_sends_member_read on events.message_sends;
create policy message_sends_member_read on events.message_sends for select to authenticated using (events.can_access_project(project_id));
revoke all on events.message_sends from public, anon, authenticated;
grant select on events.message_sends to authenticated;
grant all on events.message_sends to service_role;

create table if not exists events.message_optouts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  channel text not null check (channel in ('email', 'sms', 'whatsapp', 'push')),
  address text not null check (address <> '' and address = lower(address)),
  reason text not null default 'unsubscribed' check (reason in ('unsubscribed', 'bounced', 'complained', 'stopped', 'added_by_team')),
  send_id uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists events_message_optouts_address_idx on events.message_optouts (project_id, channel, address);

alter table events.message_optouts enable row level security;
drop policy if exists message_optouts_member_read on events.message_optouts;
create policy message_optouts_member_read on events.message_optouts for select to authenticated using (events.can_access_project(project_id));
revoke all on events.message_optouts from public, anon, authenticated;
grant select on events.message_optouts to authenticated;
grant all on events.message_optouts to service_role;

-- 1. Campaigns ------------------------------------------------------------------
alter table events.campaigns add column if not exists audience jsonb not null default '{}'::jsonb;
alter table events.campaigns add column if not exists schedule jsonb not null default '{}'::jsonb;
alter table events.campaigns add column if not exists started_at timestamptz;
alter table events.campaigns add column if not exists expanded_at timestamptz;
alter table events.campaigns add column if not exists lease_until timestamptz;
alter table events.campaigns add column if not exists error text;
create index if not exists events_campaigns_active_idx on events.campaigns (status, scheduled_at) where deleted_at is null and status in ('scheduled', 'sending');

-- Runs as the caller, so current_user tells a browser from the server.
create or replace function events.campaigns_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.metrics := '{}'::jsonb;
    new.scheduled_at := null;
    new.sent_at := null;
    new.started_at := null;
    new.expanded_at := null;
    new.lease_until := null;
    new.error := null;
    return new;
  end if;
  if old.status <> 'draft' and (
       new.content is distinct from old.content or new.audience is distinct from old.audience or new.ab is distinct from old.ab
    or new.schedule is distinct from old.schedule or new.channel is distinct from old.channel or new.type is distinct from old.type
    or new.segment_id is distinct from old.segment_id or new.event_id is distinct from old.event_id) then
    raise exception 'campaign_locked' using errcode = 'P0001', hint = 'Only a draft can be edited.';
  end if;
  new.project_id := old.project_id;
  new.status := old.status;
  new.metrics := old.metrics;
  new.scheduled_at := old.scheduled_at;
  new.sent_at := old.sent_at;
  new.started_at := old.started_at;
  new.expanded_at := old.expanded_at;
  new.lease_until := old.lease_until;
  new.error := old.error;
  return new;
end;
$$;
drop trigger if exists campaigns_guard on events.campaigns;
create trigger campaigns_guard before insert or update on events.campaigns for each row execute function events.campaigns_guard();

-- 2. The queue ------------------------------------------------------------------
-- Hands out messages that are due, a fair share per project and channel, never past a project's daily email limit.
create or replace function events.claim_messages(p_limit integer default 50, p_lease_seconds integer default 120)
returns setof events.message_sends
language plpgsql security definer set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  -- One caller at a time, so two of them can't both spend the last of a daily limit.
  perform pg_advisory_xact_lock(hashtextextended('events.claim_messages', 0));

  -- A text cut off half way may have gone out, so it isn't tried again. Email carries an idempotency key and can be.
  update events.message_sends m
     set status = 'failed', lease_until = null, updated_at = now(),
         reason = case when m.channel in ('sms', 'whatsapp') then 'Interrupted while sending, so it may have gone out.' else coalesce(m.reason, 'Interrupted while sending.') end
   where m.status = 'sending' and m.lease_until < now() and (m.attempts >= 5 or m.channel in ('sms', 'whatsapp'));

  update events.message_sends m set status = 'skipped', reason = o.reason, lease_until = null, updated_at = now()
    from events.message_optouts o
   where m.status = 'queued' and m.send_after <= now()
     and o.project_id = m.project_id and o.channel = m.channel and o.address = lower(m.address);

  return query
    with groups as (
      select distinct m.project_id, m.channel from events.message_sends m
       where (m.status = 'queued' and m.send_after <= now()) or (m.status = 'sending' and m.lease_until < now())
    ), room as (
      select g.project_id, g.channel,
             case when g.channel = 'email' and cap.per_day > 0 then
               greatest(0, cap.per_day - (select count(*) from events.message_sends s
                 where s.project_id = g.project_id and s.channel = 'email'
                   and (s.sent_at >= date_trunc('day', now()) or (s.status = 'sending' and s.lease_until >= now()))))
             else v_limit end as free
        from groups g
        left join lateral (
          select coalesce(case when c.config #>> '{deliverability,dailyCap}' ~ '^\d{1,8}$' then (c.config #>> '{deliverability,dailyCap}')::integer end, 0) as per_day
            from events.campaign_settings c where c.project_id = g.project_id and c.deleted_at is null limit 1
        ) cap on true
    ), picked as (
      select d.id from room r
       cross join lateral (
         select m.id, m.send_after, row_number() over (order by m.send_after, m.id) as place
           from events.message_sends m
           left join events.campaigns c on m.source = 'campaign' and c.id = m.source_id
          where m.project_id = r.project_id and m.channel = r.channel
            and ((m.status = 'queued' and m.send_after <= now()) or (m.status = 'sending' and m.lease_until < now()))
            and (m.source <> 'campaign' or (c.status = 'sending' and c.deleted_at is null))
          order by m.send_after, m.id
          limit least(v_limit, r.free)
       ) d
       order by d.place, d.send_after
       limit v_limit
    )
    update events.message_sends m
       set status = 'sending', attempts = m.attempts + 1, lease_until = now() + make_interval(secs => greatest(30, p_lease_seconds)), updated_at = now()
      from picked p
     where m.id = p.id and m.status in ('queued', 'sending')
    returning m.*;
end;
$$;

-- Saves the addresses behind a batch's links before the messages leave, so a fast click always finds them. p_links = { sendId: [url, ...] }.
create or replace function events.set_message_links(p_links jsonb)
returns void
language sql security definer set search_path = ''
as $$
  update events.message_sends m set links = l.value
    from jsonb_each(coalesce(p_links, '{}'::jsonb)) l(key, value)
   where m.id = l.key::uuid and jsonb_typeof(l.value) = 'array';
$$;

-- 3. What came of it --------------------------------------------------------------
-- Real counts per source (and per A/B version), straight from the rows.
create or replace function events.message_stats(p_project uuid, p_source text, p_ids uuid[] default null)
returns table (source_id uuid, step text, variant text, people bigint, queued bigint, sent bigint, failed bigint, skipped bigint, delivered bigint,
               opened bigint, clicked bigint, bounced bigint, complained bigint, unsubscribed bigint, yes bigint, no bigint, maybe bigint, last_sent_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform events.require_project_access(p_project);
  return query
    select m.source_id, m.step, m.variant, count(*),
           count(*) filter (where m.status in ('queued', 'sending')),
           count(*) filter (where m.status = 'sent'),
           count(*) filter (where m.status = 'failed'),
           count(*) filter (where m.status = 'skipped'),
           count(m.delivered_at), count(m.opened_at), count(m.clicked_at), count(m.bounced_at), count(m.complained_at), count(m.unsubscribed_at),
           count(*) filter (where m.response = 'yes'), count(*) filter (where m.response = 'no'), count(*) filter (where m.response = 'maybe'),
           max(m.sent_at)
      from events.message_sends m
     where m.project_id = p_project and m.source = p_source and (p_ids is null or m.source_id = any (p_ids))
     group by m.source_id, m.step, m.variant;
end;
$$;

-- Why people were left out or a message failed, and one project's totals per day and channel.
create or replace function events.message_reasons(p_project uuid, p_source text, p_id uuid)
returns table (status text, reason text, people bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform events.require_project_access(p_project);
  return query
    select m.status, coalesce(m.reason, ''), count(*) from events.message_sends m
     where m.project_id = p_project and m.source = p_source and m.source_id = p_id and m.status in ('failed', 'skipped')
     group by 1, 2 order by 3 desc;
end;
$$;

create or replace function events.message_totals(p_project uuid, p_days integer default 30)
returns table (day date, channel text, sent bigint, failed bigint, skipped bigint, delivered bigint, opened bigint, clicked bigint, bounced bigint, complained bigint, unsubscribed bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform events.require_project_access(p_project);
  return query
    select coalesce(m.sent_at, m.updated_at)::date, m.channel,
           count(*) filter (where m.status = 'sent'), count(*) filter (where m.status = 'failed'), count(*) filter (where m.status = 'skipped'),
           count(m.delivered_at), count(m.opened_at), count(m.clicked_at), count(m.bounced_at), count(m.complained_at), count(m.unsubscribed_at)
      from events.message_sends m
     where m.project_id = p_project and m.status in ('sent', 'failed', 'skipped')
       and coalesce(m.sent_at, m.updated_at) >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 366)))
     group by 1, 2 order by 1;
end;
$$;

-- A campaign is sent once everyone on its list has an answer. The numbers are copied onto it for older readers.
create or replace function events.finish_campaigns()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  update events.campaigns c
     set status = 'sent', sent_at = coalesce(c.sent_at, now()), lease_until = null, updated_at = now()
   where c.status = 'sending' and c.expanded_at is not null and c.deleted_at is null
     and not exists (select 1 from events.message_sends m where m.source = 'campaign' and m.source_id = c.id and m.status in ('queued', 'sending'));
  get diagnostics v_count = row_count;
  -- Opens, clicks and bounces keep arriving, so recent campaigns are counted again.
  update events.campaigns c
     set metrics = coalesce(c.metrics, '{}'::jsonb) || n.counts
    from (
      select m.source_id, jsonb_build_object('recipients', count(*), 'sent', count(*) filter (where m.status = 'sent'), 'failed', count(*) filter (where m.status = 'failed'),
             'skipped', count(*) filter (where m.status = 'skipped'), 'delivered', count(m.delivered_at), 'opened', count(m.opened_at), 'clicked', count(m.clicked_at),
             'bounced', count(m.bounced_at), 'unsubscribed', count(m.unsubscribed_at)) as counts
        from events.message_sends m
       where m.source = 'campaign' and m.source_id in (select k.id from events.campaigns k where k.status = 'sending' or (k.status in ('sent', 'paused') and k.started_at > now() - interval '14 days'))
       group by m.source_id
    ) n
   where c.id = n.source_id and not (coalesce(c.metrics, '{}'::jsonb) @> n.counts);
  return v_count;
end;
$$;

-- 4. People's answers ---------------------------------------------------------------
-- The id in the link is the person's own message, which only they were sent.
create or replace function events.message_opt_out(p_send uuid, p_reason text default 'unsubscribed')
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  m events.message_sends;
begin
  select * into m from events.message_sends where id = p_send;
  if not found or m.address = '' then return false; end if;
  insert into events.message_optouts (project_id, channel, address, reason, send_id)
  values (m.project_id, m.channel, lower(m.address), p_reason, m.id)
  on conflict (project_id, channel, address) do nothing;
  update events.message_sends set unsubscribed_at = coalesce(unsubscribed_at, now()), updated_at = now() where id = m.id and p_reason in ('unsubscribed', 'stopped');
  if m.channel = 'email' then
    update events.contacts c set consent_email = false, consent_updated_at = now()
     where c.project_id = m.project_id and lower(btrim(c.email)) = lower(m.address) and c.consent_email and p_reason in ('unsubscribed', 'complained');
    delete from events.organiser_followers f where f.project_id = m.project_id and lower(f.email) = lower(m.address) and p_reason in ('unsubscribed', 'complained');
  end if;
  return true;
end;
$$;

-- Undo from the same page. An address that bounced or complained stays out.
create or replace function events.message_opt_in(p_send uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  m events.message_sends;
begin
  select * into m from events.message_sends where id = p_send;
  if not found then return false; end if;
  delete from events.message_optouts o
   where o.project_id = m.project_id and o.channel = m.channel and o.address = lower(m.address) and o.reason in ('unsubscribed', 'stopped');
  if not found then return false; end if;
  update events.message_sends set unsubscribed_at = null, updated_at = now() where id = m.id;
  return true;
end;
$$;

-- A delivery report from the mail or text provider. Safe to receive twice.
create or replace function events.message_event(p_provider_id text, p_type text, p_at timestamptz default now(), p_hard boolean default false, p_reason text default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  m events.message_sends;
begin
  if coalesce(p_provider_id, '') = '' then return false; end if;
  select * into m from events.message_sends where provider_id = p_provider_id for update;
  if not found then return false; end if;
  update events.message_sends
     set delivered_at = case when p_type = 'delivered' then coalesce(delivered_at, p_at) else delivered_at end,
         opened_at = case when p_type = 'opened' then coalesce(opened_at, p_at) else opened_at end,
         clicked_at = case when p_type = 'clicked' then coalesce(clicked_at, p_at) else clicked_at end,
         bounced_at = case when p_type in ('bounced', 'failed') then coalesce(bounced_at, p_at) else bounced_at end,
         complained_at = case when p_type = 'complained' then coalesce(complained_at, p_at) else complained_at end,
         reason = case when p_type in ('bounced', 'failed') then coalesce(left(p_reason, 300), reason) else reason end,
         status = case when p_type = 'failed' and status = 'sent' then 'failed' else status end,
         updated_at = now()
   where id = m.id;
  if p_type = 'complained' or (p_type = 'bounced' and p_hard) then
    perform events.message_opt_out(m.id, case when p_type = 'complained' then 'complained' else 'bounced' end);
  end if;
  return true;
end;
$$;

-- 5. A limit for public pages -------------------------------------------------------
create table if not exists events.public_rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);
alter table events.public_rate_limits enable row level security;
revoke all on events.public_rate_limits from public, anon, authenticated;
grant all on events.public_rate_limits to service_role;

-- True while the caller is within p_limit hits per window.
create or replace function events.allow_public_hit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_hits integer;
begin
  insert into events.public_rate_limits as l (key, window_start, hits) values (left(p_key, 200), now(), 1)
  on conflict (key) do update
    set hits = case when l.window_start < now() - make_interval(secs => p_window_seconds) then 1 else l.hits + 1 end,
        window_start = case when l.window_start < now() - make_interval(secs => p_window_seconds) then now() else l.window_start end
  returning hits into v_hits;
  if random() < 0.01 then delete from events.public_rate_limits where window_start < now() - interval '1 day'; end if;
  return v_hits <= p_limit;
end;
$$;

revoke all on function events.campaigns_guard() from public;
revoke all on function events.claim_messages(integer, integer) from public, anon, authenticated;
revoke all on function events.set_message_links(jsonb) from public, anon, authenticated;
revoke all on function events.message_stats(uuid, text, uuid[]) from public, anon;
revoke all on function events.message_reasons(uuid, text, uuid) from public, anon;
revoke all on function events.message_totals(uuid, integer) from public, anon;
revoke all on function events.finish_campaigns() from public, anon, authenticated;
revoke all on function events.message_opt_out(uuid, text) from public, anon, authenticated;
revoke all on function events.message_opt_in(uuid) from public, anon, authenticated;
revoke all on function events.message_event(text, text, timestamptz, boolean, text) from public, anon, authenticated;
revoke all on function events.allow_public_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function events.message_stats(uuid, text, uuid[]) to authenticated, service_role;
grant execute on function events.message_reasons(uuid, text, uuid) to authenticated, service_role;
grant execute on function events.message_totals(uuid, integer) to authenticated, service_role;
grant execute on function events.claim_messages(integer, integer) to service_role;
grant execute on function events.set_message_links(jsonb) to service_role;
grant execute on function events.finish_campaigns() to service_role;
grant execute on function events.message_opt_out(uuid, text) to service_role;
grant execute on function events.message_opt_in(uuid) to service_role;
grant execute on function events.message_event(text, text, timestamptz, boolean, text) to service_role;
grant execute on function events.allow_public_hit(text, integer, integer) to service_role;

-- The registrations and orders behind a batch of addresses, however the guest capitalised theirs.
create or replace function events.guest_email_context(p_event_ids uuid[], p_emails text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'registrations', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'event_id', r.event_id, 'name', r.name, 'email', r.email, 'status', r.status,
        'waitlist_position', r.waitlist_position, 'deleted_at', r.deleted_at, 'created_at', r.created_at) order by r.created_at desc), '[]'::jsonb)
      from events.registrations r where r.event_id = any (p_event_ids) and lower(btrim(r.email)) = any (p_emails)),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'event_id', o.event_id, 'buyer_name', o.buyer_name, 'buyer_email', o.buyer_email,
        'ticket_name', o.ticket_name, 'total', o.total, 'status', o.status, 'cancelled_at', o.cancelled_at, 'created_at', o.created_at) order by o.created_at desc), '[]'::jsonb)
      from events.event_orders o where o.event_id = any (p_event_ids) and lower(btrim(o.buyer_email)) = any (p_emails)));
$$;
revoke all on function events.guest_email_context(uuid[], text[]) from public, anon, authenticated;
grant execute on function events.guest_email_context(uuid[], text[]) to service_role;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.guest_email_context(uuid[], text[]);
drop trigger if exists campaigns_guard on events.campaigns;
drop function if exists events.campaigns_guard();
drop function if exists events.allow_public_hit(text, integer, integer);
drop table if exists events.public_rate_limits;
drop function if exists events.message_event(text, text, timestamptz, boolean, text);
drop function if exists events.message_opt_in(uuid);
drop function if exists events.message_opt_out(uuid, text);
drop function if exists events.finish_campaigns();
drop function if exists events.message_totals(uuid, integer);
drop function if exists events.message_reasons(uuid, text, uuid);
drop function if exists events.message_stats(uuid, text, uuid[]);
drop function if exists events.set_message_links(jsonb);
drop function if exists events.claim_messages(integer, integer);
drop table if exists events.message_optouts;
drop table if exists events.message_sends;
drop index if exists events.events_campaigns_active_idx;
alter table events.campaigns drop column if exists error;
alter table events.campaigns drop column if exists lease_until;
alter table events.campaigns drop column if exists expanded_at;
alter table events.campaigns drop column if exists started_at;
alter table events.campaigns drop column if exists schedule;
alter table events.campaigns drop column if exists audience;
notify pgrst, 'reload schema';
