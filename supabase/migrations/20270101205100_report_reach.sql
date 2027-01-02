-- The remaining reports: engagement, sponsors, audience, the sales pace behind a forecast, and Overview.
-- Same rules as 20270101204500. People who may only see some events get those events' rows; a survey or poll counts when it is set to one of them.
-- Email Performance reads events.message_totals and events.message_stats, and Surveys & NPS reads events.community_results, so neither is counted again here.
-- @up

-- What guests did: chat, board posts, poll and survey answers, session check-ins and time in online rooms.
create or replace function events.report_engagement(p_project uuid, p_event uuid default null, p_days integer default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_r record;
  v_out jsonb;
begin
  select * into v_r from events.report_range(p_project, v_ids, p_days, p_to);
  with rec as materialized (
    select c.id, c.module, coalesce(nullif(c.name, ''), 'Untitled') as name, c.status from events.community_records c
     where c.project_id = p_project and c.deleted_at is null and (v_ids is null or c.config #>> '{audience,eventId}' = any (select x::text from unnest(v_ids) x))),
  acts as materialized (
    select a.kind, a.at, a.ref, (a.at at time zone v_r.zone) as local from (
      select 'chat' as kind, m.created_at as at, c.id::text as ref from events.chat_messages m join events.chat_channels c on c.id = m.channel_id
       where c.project_id = p_project and m.deleted_at is null and m.sender_kind = 'member' and (v_ids is null or c.event_id = any (v_ids))
      union all
      select 'board', t.created_at, b.id::text from events.board_topics t join events.boards b on b.id = t.board_id
       where b.project_id = p_project and t.deleted_at is null and t.author_kind = 'member' and (v_ids is null or b.event_id = any (v_ids))
      union all
      select 'board', q.created_at, b.id::text from events.board_posts q join events.board_topics t on t.id = q.topic_id join events.boards b on b.id = t.board_id
       where b.project_id = p_project and q.deleted_at is null and q.author_kind = 'member' and (v_ids is null or b.event_id = any (v_ids))
      union all
      select case rec.module when 'poll' then 'poll' else 'survey' end, r.created_at, rec.id::text from events.community_responses r join rec on rec.id = r.record_id
      union all
      select 'session', a.checked_in_at, a.event_id::text || '|' || a.session_id from events.checkin_attendance a
       where a.project_id = p_project and a.deleted_at is null and a.status = 'in' and a.session_id is not null and (v_ids is null or a.event_id = any (v_ids))) a),
  cur as materialized (select * from acts where (v_r.from_day is null or local::date >= v_r.from_day) and (v_r.to_day is null or local::date <= v_r.to_day)),
  prev as (select * from acts where v_r.from_day is not null and local::date < v_r.from_day and local::date >= v_r.prev_from)
  select jsonb_build_object(
    'range', jsonb_build_object('zone', v_r.zone, 'today', v_r.today, 'from', v_r.from_day, 'to', coalesce(v_r.to_day, v_r.today)),
    'totals', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) as n from cur group by kind) t),
    'previous', case when v_r.from_day is null then null else (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) as n from prev group by kind) t) end,
    'series', (select coalesce(jsonb_agg(to_jsonb(s) order by s.day, s.kind), '[]'::jsonb) from (select local::date as day, kind, count(*) as count from cur group by 1, 2) s),
    'hours', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from (select extract(isodow from local)::integer as dow, extract(hour from local)::integer as hour, count(*) as count from cur group by 1, 2) s),
    'polls', (select coalesce(jsonb_agg(to_jsonb(s) order by s.people desc, s.name), '[]'::jsonb) from (
      select rec.id, rec.name, rec.module, rec.status, count(*) as people from cur join rec on rec.id::text = cur.ref where cur.kind in ('poll', 'survey') group by rec.id, rec.name, rec.module, rec.status order by count(*) desc limit 50) s),
    'channels', (select coalesce(jsonb_agg(to_jsonb(s) order by s.messages desc), '[]'::jsonb) from (
      select coalesce(nullif(c.name, ''), 'Chat') as name, coalesce(e.name, '') as event, count(*) as messages from cur join events.chat_channels c on c.id::text = cur.ref left join events.events e on e.id = c.event_id
       where cur.kind = 'chat' group by c.id, c.name, e.name order by count(*) desc limit 50) s),
    'sessions', (select coalesce(jsonb_agg(to_jsonb(s) order by s.people desc), '[]'::jsonb) from (
      select coalesce((select nullif(x ->> 'name', '') from jsonb_array_elements(case when jsonb_typeof(e.metadata #> '{checkinSessions,sessions}') = 'array' then e.metadata #> '{checkinSessions,sessions}' else '[]'::jsonb end) x
                        where x ->> 'id' = a.session_id limit 1), 'Session') as name, coalesce(e.name, '') as event, sum(a.people) as people
        from (select t.event_id, t.session_id, coalesce(t.order_id, t.registration_id, t.id) as who, max(greatest(1, coalesce(t.party_size, 1))) as people from events.checkin_attendance t
               where t.project_id = p_project and t.deleted_at is null and t.status = 'in' and t.session_id is not null and (v_ids is null or t.event_id = any (v_ids))
                 and (v_r.from_day is null or (t.checked_in_at at time zone v_r.zone)::date >= v_r.from_day) and (v_r.to_day is null or (t.checked_in_at at time zone v_r.zone)::date <= v_r.to_day)
               group by 1, 2, 3) a join events.events e on e.id = a.event_id
       group by a.event_id, a.session_id, e.name, e.metadata order by sum(a.people) desc limit 50) s),
    'rooms', case when v_ids is not null then '[]'::jsonb else (select coalesce(jsonb_agg(to_jsonb(s) order by s.people desc), '[]'::jsonb) from (
      select coalesce(nullif(c.name, ''), 'Online room') as name, count(*) as people, round(sum(p.seconds_watched) / 60.0)::integer as minutes
        from events.room_presence p left join events.conference_records c on c.id = p.room_id
       where p.project_id = p_project and p.deleted_at is null and (v_r.from_day is null or (p.joined_at at time zone v_r.zone)::date >= v_r.from_day) and (v_r.to_day is null or (p.joined_at at time zone v_r.zone)::date <= v_r.to_day)
       group by p.room_id, c.name order by count(*) desc limit 50) s) end
  ) into v_out;
  return v_out;
end;
$$;

-- What each sponsor or exhibitor paid against the leads captured for them.
create or replace function events.report_sponsors(p_project uuid, p_event uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_zone text;
  v_out jsonb;
begin
  select r.zone into v_zone from events.report_range(p_project, v_ids, null) r;
  with ev as materialized (
    select e.id, coalesce(nullif(e.name, ''), 'Untitled event') as name, events.order_currency(null, e.metadata) as currency from events.events e
     where e.project_id = p_project and e.deleted_at is null and (v_ids is null or e.id = any (v_ids))),
  spots as (
    select ev.id as event_id, s.spot from events.event_sponsorship es join ev on ev.id = es.event_id
      cross join lateral jsonb_array_elements(case when jsonb_typeof(es.spots) = 'array' then es.spots else '[]'::jsonb end) s(spot)),
  fills as materialized (
    select s.event_id, nullif(f ->> 'sponsorId', '') as sponsor_id, btrim(coalesce(f #>> '{sponsor,name}', '')) as name, greatest(0, coalesce(events.as_number(f ->> 'amount'), 0)) as amount,
           coalesce(f ->> 'status', 'confirmed') as status, coalesce(nullif(s.spot ->> 'name', ''), 'Sponsorship') as spot
      from spots s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.spot -> 'fills') = 'array' then s.spot -> 'fills' else '[]'::jsonb end) f),
  booths as (
    select b.event_id, btrim(coalesce(b.exhibitor_name, '')) as name, coalesce(b.price, 0) as amount from events.booth_assignments b join ev on ev.id = b.event_id where b.status = 'sold' and b.released_at is null),
  leads as materialized (
    select l.event_id, btrim(coalesce(l.exhibitor, '')) as name, nullif(split_part(coalesce(l.exhibitor_ref, ''), ':', 2), '') as ref_id, l.captured_at from events.checkin_leads l join ev on ev.id = l.event_id where l.deleted_at is null),
  named as materialized (
    select x.event_id, x.captured_at, lower(x.name) as who, x.name from (
      select l.event_id, l.captured_at, coalesce((select nullif(f.name, '') from fills f where f.event_id = l.event_id and f.sponsor_id = l.ref_id limit 1), l.name) as name from leads l) x),
  who as (
    select x.event_id, lower(x.name) as who, max(x.name) as name from (select event_id, name from fills union all select event_id, name from booths union all select event_id, name from named) x where x.name <> '' group by x.event_id, lower(x.name)),
  sums as materialized (
    select w.event_id, ev.name as event, ev.currency, w.name,
           coalesce((select sum(f.amount) from fills f where f.event_id = w.event_id and lower(f.name) = w.who and f.status = 'confirmed'), 0) as sponsorship,
           coalesce((select sum(f.amount) from fills f where f.event_id = w.event_id and lower(f.name) = w.who and f.status <> 'confirmed'), 0) as pending,
           coalesce((select sum(b.amount) from booths b where b.event_id = w.event_id and lower(b.name) = w.who), 0) as booth,
           coalesce((select string_agg(distinct f.spot, ', ') from fills f where f.event_id = w.event_id and lower(f.name) = w.who), '') as spots,
           (select count(*) from named n where n.event_id = w.event_id and n.who = w.who) as leads
      from who w join ev on ev.id = w.event_id)
  select jsonb_build_object(
    'range', jsonb_build_object('zone', v_zone),
    'sponsors', (select coalesce(jsonb_agg(to_jsonb(r) order by r.sponsorship + r.booth desc, r.leads desc, r.name), '[]'::jsonb) from (select * from sums order by sponsorship + booth desc, leads desc limit 500) r),
    'count', (select count(*) from sums where sponsorship + pending + booth > 0),
    'money', (select coalesce(jsonb_agg(to_jsonb(m) order by m.confirmed desc), '[]'::jsonb) from (select currency, sum(sponsorship) as confirmed, sum(pending) as pending, sum(booth) as booths from sums group by currency having sum(sponsorship + pending + booth) > 0) m),
    'leads', (select count(*) from leads),
    'series', (select coalesce(jsonb_agg(to_jsonb(s) order by s.day), '[]'::jsonb) from (select (captured_at at time zone v_zone)::date as day, count(*) as leads from leads where captured_at is not null group by 1) s),
    'spots', (select jsonb_build_object('total', coalesce(sum(greatest(1, coalesce(events.as_number(spot ->> 'quantity'), 1))), 0), 'filled', (select count(*) from fills)) from spots),
    'enquiries', (select jsonb_build_object('total', count(*), 'won', count(q.sponsor_id)) from events.sponsor_enquiries q join ev on ev.id = q.event_id where q.deleted_at is null)
  ) into v_out;
  return v_out;
end;
$$;

-- Who the guests are, from what they told you: choice questions on forms and tickets, plus what the orders themselves show.
-- Diet, allergy and access answers are health information, so they stay on their own screen and are left out here.
create or replace function events.report_audience(p_project uuid, p_event uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, p_event);
  v_private constant text := '(diet|allerg|accessib|mobility|disab|medical|health|terms|consent|agree)';
  v_out jsonb;
begin
  with fields as materialized (
    select btrim(f ->> 'label') as label, coalesce(nullif(f ->> 'id', ''), btrim(f ->> 'label')) as key from (
      select x as f from events.registration_forms r cross join lateral jsonb_array_elements(case when jsonb_typeof(r.fields) = 'array' then r.fields else '[]'::jsonb end) x where r.project_id = p_project and r.deleted_at is null
      union all
      select x from events.events e cross join lateral jsonb_array_elements(case when jsonb_typeof(e.metadata -> 'questions') = 'array' then e.metadata -> 'questions' else '[]'::jsonb end) x where e.project_id = p_project and (v_ids is null or e.id = any (v_ids))) s
     where btrim(coalesce(f ->> 'label', '')) <> '' and f ->> 'type' in ('select', 'radio', 'checkbox', 'multiselect', 'choice', 'multi', 'yesno') and f ->> 'label' !~* v_private
     group by 1, 2),
  people as materialized (select * from events.report_people(p_project, v_ids) where kind <> 'extra'),
  answers as (
    select f.label, v.value as answer from events.registrations r
      cross join lateral jsonb_each(case when jsonb_typeof(r.answers) = 'object' then r.answers else '{}'::jsonb end) a
      cross join lateral (select x.label from fields x where x.label = btrim(a.key) or x.key = a.key limit 1) f
      cross join lateral jsonb_array_elements_text(case when jsonb_typeof(a.value) = 'array' then a.value else jsonb_build_array(a.value) end) v
     where r.project_id = p_project and r.deleted_at is null and (v_ids is null or r.event_id = any (v_ids)) and r.status in ('Confirmed', 'Checked-in')
    union all
    select btrim(q.label), v.value from events.ticket_question_answers t join events.ticket_questions q on q.id = t.question_id and q.type in ('select', 'checkbox')
      join events.events e on e.id = t.event_id and e.project_id = p_project
      cross join lateral jsonb_array_elements_text(case when jsonb_typeof(t.value) = 'array' then t.value else jsonb_build_array(t.value) end) v
     where (v_ids is null or t.event_id = any (v_ids)) and t.registration_id is not null and q.label !~* v_private),
  tally as (
    select label, case lower(answer) when 'true' then 'Yes' when 'false' then 'No' else left(btrim(answer), 80) end as answer, count(*) as people from answers where btrim(coalesce(answer, '')) <> '' group by 1, 2),
  ranked as (select t.*, row_number() over (partition by label order by people desc, answer) as place, sum(people) over (partition by label) as answered from tally t),
  guests as materialized (select distinct p.event_id, p.email from people p where p.email <> ''),
  buyers as materialized (select email, count(distinct event_id) as events from guests group by email),
  book as (select c.location, c.company from events.contacts c where c.project_id = p_project and c.deleted_at is null and lower(btrim(c.email)) in (select email from buyers)),
  lead as (
    select greatest(0, e.event_date - o.day) as days, o.qty from events.report_orders(p_project, v_ids) o join events.events e on e.id = o.event_id where o.held and e.event_date is not null)
  select jsonb_build_object(
    'people', (select coalesce(sum(party), 0) from people),
    'guests', (select count(*) from buyers),
    'returning', (select count(*) from buyers where events > 1),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('label', q.label, 'answered', q.answered, 'answers', q.answers) order by q.answered desc, q.label), '[]'::jsonb) from (
      select label, max(answered) as answered, jsonb_agg(jsonb_build_object('answer', answer, 'people', people) order by people desc, answer) as answers from ranked where place <= 12 group by label order by max(answered) desc limit 20) q),
    'locations', (select coalesce(jsonb_agg(to_jsonb(s) order by s.people desc, s.name), '[]'::jsonb) from (select max(btrim(location)) as name, count(*) as people from book where btrim(coalesce(location, '')) <> '' group by lower(btrim(location)) order by count(*) desc limit 15) s),
    'companies', (select coalesce(jsonb_agg(to_jsonb(s) order by s.people desc, s.name), '[]'::jsonb) from (select max(btrim(company)) as name, count(*) as people from book where btrim(coalesce(company, '')) <> '' group by lower(btrim(company)) order by count(*) desc limit 15) s),
    'parties', (select coalesce(jsonb_agg(to_jsonb(s) order by s.size), '[]'::jsonb) from (select least(party, 6) as size, count(*) as bookings from people group by 1) s),
    'lead', (select coalesce(jsonb_agg(to_jsonb(s) order by s.bucket), '[]'::jsonb) from (
      select case when days <= 0 then 0 when days <= 2 then 1 when days <= 7 then 2 when days <= 14 then 3 when days <= 30 then 4 when days <= 60 then 5 else 6 end as bucket, sum(qty) as tickets from lead group by 1) s)
  ) into v_out;
  return v_out;
end;
$$;

-- Day by day sales of the events still to come. The app works out the forecast from it (lib/analytics/forecast.js).
create or replace function events.report_pace(p_project uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project);
  v_out jsonb;
begin
  with ev as materialized (
    select e.id, coalesce(nullif(e.name, ''), 'Untitled event') as name, e.status, e.event_date as date, coalesce(e.capacity, 0) as capacity, z.today, events.order_currency(null, e.metadata) as currency
      from events.events e cross join lateral (select (now() at time zone events.safe_zone(e.timezone))::date as today) z
     where e.project_id = p_project and e.deleted_at is null and coalesce(e.status, 'Draft') not in ('Draft', 'Cancelled', 'Ended') and e.event_date >= z.today and (v_ids is null or e.id = any (v_ids))),
  o as materialized (select o.* from events.report_orders(p_project, v_ids) o join ev on ev.id = o.event_id where o.held)
  select jsonb_build_object('events', coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'name', x.name, 'status', x.status, 'date', x.date, 'capacity', x.capacity, 'today', x.today, 'currency', x.currency,
      'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'currency', d.currency, 'tickets', d.tickets, 'orders', d.orders, 'net', d.net) order by d.day), '[]'::jsonb)
                 from (select o.day, o.currency, sum(o.qty) as tickets, count(*) as orders, sum(o.total - o.refunded) as net from o where o.event_id = x.id group by o.day, o.currency) d)) order by x.date, x.name), '[]'::jsonb))
    into v_out from (select * from ev order by date, name limit 100) x;
  return v_out;
end;
$$;

-- Overview: small per-event totals the screen can add up for the events someone picks.
create or replace function events.report_overview(p_project uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[] := events.report_events(p_project, null, 'events.overview.view');
  v_r record;
  v_week date;
  v_out jsonb;
begin
  select * into v_r from events.report_range(p_project, v_ids, 30);
  v_week := date_trunc('week', v_r.today)::date - 77;
  with ev as materialized (
    select e.id, coalesce(nullif(e.name, ''), 'Untitled event') as name, coalesce(e.status, 'Draft') as status, e.event_date as date, coalesce(e.capacity, 0) as capacity, (now() at time zone z.zone)::date as today, z.zone
      from events.events e cross join lateral (select events.safe_zone(e.timezone) as zone) z where e.project_id = p_project and e.deleted_at is null and (v_ids is null or e.id = any (v_ids))),
  o as materialized (select * from events.report_orders(p_project, v_ids)),
  owner as materialized (select distinct event_id, email from o where email <> ''),
  r as materialized (
    select r.event_id, r.status, greatest(1, coalesce(r.party_size, 1)) as party, (r.created_at at time zone coalesce(ev.zone, v_r.zone))::date as day, w.email is not null as covered
      from events.registrations r left join ev on ev.id = r.event_id left join owner w on w.event_id = r.event_id and w.email = lower(btrim(coalesce(r.email, '')))
     where r.project_id = p_project and r.deleted_at is null and (v_ids is null or r.event_id = any (v_ids))),
  people as materialized (
    select p.event_id, p.kind, p.party, p.arrived, (p.first_in at time zone coalesce(ev.zone, v_r.zone))::date as day from events.report_people(p_project, v_ids) p left join ev on ev.id = p.event_id),
  spans as (select 'now' as span, v_r.from_day as a, null::date as b union all select 'before', v_r.prev_from, v_r.prev_to),
  sold as materialized (select o.event_id, sum(o.qty) filter (where o.held) as tickets, sum(o.qty) filter (where o.held and o.day > ev.today - 7) as week from o join ev on ev.id = o.event_id group by o.event_id),
  came as materialized (select event_id, sum(party) filter (where kind <> 'extra') as expected, sum(arrived) filter (where kind <> 'extra') as came, sum(arrived) as arrived from people group by event_id),
  worth as materialized (select event_id, currency, sum(total - refunded) as net from o group by event_id, currency)
  select jsonb_build_object(
    'zone', v_r.zone, 'today', v_r.today,
    'signups', (select coalesce(sum(qty), 0) from o) + (select coalesce(sum(party), 0) from r where not covered),
    'expected', (select coalesce(sum(party), 0) from people where kind <> 'extra'),
    'arrived', (select coalesce(sum(arrived), 0) from people),
    'money', (select coalesce(jsonb_agg(to_jsonb(m) order by m.gross desc), '[]'::jsonb) from (select currency, sum(total) as gross, sum(total - refunded) as net from o group by currency) m),
    'test', (select count(*) from o where is_test and total > 0),
    'spans', (select jsonb_object_agg(s.span, jsonb_build_object(
        'signups', (select coalesce(sum(qty), 0) from o where day >= s.a and (s.b is null or day <= s.b)) + (select coalesce(sum(party), 0) from r where not covered and day >= s.a and (s.b is null or day <= s.b)),
        'rsvps', (select count(*) from r where day >= s.a and (s.b is null or day <= s.b)),
        'arrived', (select coalesce(sum(arrived), 0) from people where day >= s.a and (s.b is null or day <= s.b)),
        'money', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from (select currency, sum(total - refunded) as net from o where day >= s.a and (s.b is null or day <= s.b) group by currency) m))) from spans s),
    'weeks', (select jsonb_agg(v_week + n * 7 order by n) from generate_series(0, 11) n),
    'trend', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select event_id as event, date_trunc('week', day)::date as week, 'rsvps' as kind, '' as currency, count(*)::numeric as value from r where day >= v_week group by 1, 2
      union all select event_id, date_trunc('week', day)::date, 'tickets', '', sum(qty) from o where held and day >= v_week group by 1, 2
      union all select event_id, date_trunc('week', day)::date, 'revenue', currency, sum(total - refunded) from o where day >= v_week group by 1, 2, 4) t),
    'mix', (select coalesce(jsonb_agg(to_jsonb(t) order by t.tickets desc), '[]'::jsonb) from (
      select o.event_id as event, l.name, sum(l.qty) as tickets from o cross join lateral events.report_lines(o.metadata, o.ticket_name, o.ticket_price, o.qty, o.total) l where o.held group by o.event_id, l.name) t),
    'waitlist', (select jsonb_build_object('people', count(*), 'events', count(distinct event_id)) from r where status = 'Waitlisted'),
    'refunds', (select count(*) from events.refund_requests q where q.project_id = p_project and q.deleted_at is null and q.status = 'Requested' and (v_ids is null or q.event_id = any (v_ids))),
    'disputes', (select count(*) from events.order_disputes q where q.project_id = p_project and q.deleted_at is null and q.status = 'Needs response' and (v_ids is null or q.order_id in (select id from o))),
    'events', (select coalesce(jsonb_agg(to_jsonb(x) order by x.date desc nulls last, x.name), '[]'::jsonb) from (
      select ev.id, ev.name, ev.status, ev.date, ev.capacity, ev.date >= ev.today as upcoming, ev.date <= ev.today as started, coalesce(s.tickets, 0) as tickets, coalesce(s.week, 0) as week,
             coalesce(c.expected, 0) as expected, coalesce(c.came, 0) as came, coalesce(c.arrived, 0) as arrived,
             (select coalesce(jsonb_agg(jsonb_build_object('currency', w.currency, 'net', w.net) order by w.net desc), '[]'::jsonb) from worth w where w.event_id = ev.id) as money
        from ev left join sold s on s.event_id = ev.id left join came c on c.event_id = ev.id) x)
  ) into v_out;
  return v_out;
end;
$$;

revoke all on function events.report_engagement(uuid, uuid, integer, date) from public, anon;
revoke all on function events.report_sponsors(uuid, uuid) from public, anon;
revoke all on function events.report_audience(uuid, uuid) from public, anon;
revoke all on function events.report_pace(uuid) from public, anon;
revoke all on function events.report_overview(uuid) from public, anon;
grant execute on function events.report_engagement(uuid, uuid, integer, date), events.report_sponsors(uuid, uuid), events.report_audience(uuid, uuid), events.report_pace(uuid), events.report_overview(uuid)
  to authenticated, service_role;

-- @down
drop function if exists events.report_overview(uuid);
drop function if exists events.report_pace(uuid);
drop function if exists events.report_audience(uuid, uuid);
drop function if exists events.report_sponsors(uuid, uuid);
drop function if exists events.report_engagement(uuid, uuid, integer, date);
