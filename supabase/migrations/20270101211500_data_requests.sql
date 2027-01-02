-- @up
-- Privacy requests: everything a project holds about one email address can be read out, and erased.

-- Copies a jsonb value without a person: their address and names go, and an object that is about them loses its personal fields.
create or replace function events.redact_json(p_value jsonb, p_email text, p_names text[], p_about boolean default false)
returns jsonb
language plpgsql immutable set search_path = ''
as $$
declare
  v_about boolean;
  v_text text;
begin
  case jsonb_typeof(p_value)
    when 'string' then
      v_text := p_value #>> '{}';
      if lower(btrim(v_text)) = p_email or lower(btrim(v_text)) = any (p_names) then return '"Erased"'::jsonb; end if;
      if position(p_email in lower(v_text)) > 0 then
        -- Only the whole address: ann@x.com is also the end of joann@x.com.
        return to_jsonb(regexp_replace(v_text, '(?<![[:alnum:]._%+-])' || regexp_replace(p_email, '([.^$*+?()\[\]{}\\|-])', '\\\1', 'g') || '(?![[:alnum:]-]|\.[[:alnum:]])', 'Erased', 'gi'));
      end if;
      return p_value;
    when 'array' then
      return (select coalesce(jsonb_agg(events.redact_json(i.value, p_email, p_names) order by i.ordinality), '[]'::jsonb) from jsonb_array_elements(p_value) with ordinality i);
    when 'object' then
      v_about := p_about or exists (select 1 from jsonb_each_text(p_value) e where lower(btrim(e.value)) = p_email);
      return (select coalesce(jsonb_object_agg(k.key, case
          when v_about and lower(k.key) in ('phone', 'mobile', 'address', 'company', 'title', 'dietary', 'accessibility', 'note', 'notes', 'message', 'listed') then 'null'::jsonb
          when v_about and lower(k.key) = 'answers' then '{}'::jsonb
          when lower(k.key) = 'name' and lower(btrim(p_value->>'email')) = p_email then '"Erased"'::jsonb
          else events.redact_json(k.value, p_email, p_names) end), '{}'::jsonb) from jsonb_each(p_value) k);
    else return p_value;
  end case;
end;
$$;
revoke all on function events.redact_json(jsonb, text, text[], boolean) from public, anon, authenticated;

-- Where a guest's data lives. $1 project, $2 email, $3 their orders, $4 their registrations, $5 their contacts.
-- `erase` is 'delete', 'keep', or the columns to overwrite; `r` in it is events.redact_json for this person.
create or replace function events.person_sources()
returns table (section text, tbl text, cond text, erase text)
language sql immutable set search_path = ''
as $$
  values
    ('Messages with the team', 'portal_threads', 't.project_id = $1 and (lower(btrim(t.member_email)) = $2 or t.order_id = any ($3))', 'delete'),
    ('Contact history', 'contact_activity', 't.contact_id = any ($5)', 'delete'),
    ('Answers to ticket questions', 'ticket_question_answers', 't.registration_id = any ($4) or (t.project_id = $1 and t.client_ref::text in (select o.metadata->>''clientRef'' from events.event_orders o where o.id = any ($3)))', 'delete'),
    ('Dietary requests', 'dietary_requests', 't.project_id = $1 and (lower(btrim(t.email)) = $2 or t.registration_id = any ($4))', 'delete'),
    ('Event invitations', 'event_invites', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'delete'),
    ('Survey and poll answers', 'community_responses', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'delete'),
    ('Community lists', 'community_people', 'lower(btrim(t.email)) = $2 and exists (select 1 from events.community_records c where c.id = t.record_id and c.project_id = $1)', 'delete'),
    ('Followers', 'organiser_followers', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'delete'),
    ('Package enquiries', 'package_enquiries', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'delete'),
    ('Sponsorship enquiries', 'sponsor_enquiries', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'delete'),
    ('Message sequences', 'sequence_enrolments', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'delete'),
    ('Emails about their bookings', 'guest_emails', 't.project_id = $1 and lower(btrim(t.to_email)) = $2', 'delete'),
    ('Checkout visits', 'link_intents', 'lower(btrim(t.email)) = $2 and exists (select 1 from events.events e where e.id = t.event_id and e.project_id = $1)', 'delete'),
    ('Sign-in codes', 'attendee_codes', 'lower(btrim(t.email)) = $2 and exists (select 1 from events.events e where e.id = t.event_id and e.project_id = $1)', 'delete'),
    ('Messages sent to them', 'message_sends', 't.project_id = $1 and (lower(btrim(t.address)) = $2 or t.contact_id = any ($5))',
      'name = '''', address = '''', contact_id = null, content = null, dedupe_key = ''erased:'' || t.id, status = case when t.status in (''queued'', ''sending'') then ''skipped'' else t.status end, reason = case when t.status in (''queued'', ''sending'') then ''erased'' else t.reason end'),
    ('Check-ins', 'checkin_attendance', 't.registration_id = any ($4) or t.order_id = any ($3)', 'attendee_name = ''Erased guest'', metadata = r(t.metadata)'),
    ('Check-in conflicts', 'checkin_conflicts', 't.registration_id = any ($4) or t.order_id = any ($3)', 'attendee_name = ''Erased guest'', note = '''''),
    ('Capacity overrides', 'capacity_overrides', 't.registration_id = any ($4) or t.order_id = any ($3)', 'attendee_name = ''Erased guest'''),
    ('Leads captured by exhibitors', 'checkin_leads', 't.registration_id = any ($4) or t.order_id = any ($3) or (t.project_id = $1 and lower(btrim(t.contact->>''email'')) = $2)', 'delete'),
    ('Tap records', 'nfc_taps', 't.registration_id = any ($4) or t.order_id = any ($3)', 'attendee_name = ''Erased guest'', metadata = r(t.metadata)'),
    ('Badges', 'nfc_credentials', 't.registration_id = any ($4) or t.order_id = any ($3)', 'label = '''', notes = '''', metadata = r(t.metadata)'),
    ('Badge history', 'smart_badge_events', 't.registration_id = any ($4) or t.order_id = any ($3)', 'holder_name = ''Erased guest'''),
    ('Items handed out', 'inventory_redemptions', 't.registration_id = any ($4) or t.order_id = any ($3) or (t.project_id = $1 and lower(btrim(t.attendee_email)) = $2)', 'attendee_name = ''Erased guest'', attendee_email = '''''),
    ('Seats', 'seat_assignments', 't.order_id = any ($3) or (lower(btrim(t.attendee_email)) = $2 and exists (select 1 from events.events e where e.id = t.event_id and e.project_id = $1))', 'attendee_name = ''Erased guest'', attendee_email = '''', note = null'),
    ('Seating plans', 'seating_chart_assignments', 't.project_id = $1 and lower(btrim(t.guest_email)) = $2', 'guest_name = ''Erased guest'', guest_email = '''', meal = '''', dietary = '''', notes = '''''),
    ('Booths', 'booth_assignments', 't.order_id = any ($3) or (lower(btrim(t.exhibitor_email)) = $2 and exists (select 1 from events.events e where e.id = t.event_id and e.project_id = $1))', 'exhibitor_name = ''Erased'', exhibitor_email = '''', note = null'),
    ('Ticket transfers', 'ticket_transfers', 't.project_id = $1 and $2 in (lower(btrim(t.from_email)), lower(btrim(t.to_email)))',
      'from_name = case when lower(btrim(t.from_email)) = $2 then ''Erased'' else t.from_name end, to_name = case when lower(btrim(t.to_email)) = $2 then ''Erased'' else t.to_name end, from_email = case when lower(btrim(t.from_email)) = $2 then '''' else t.from_email end, to_email = case when lower(btrim(t.to_email)) = $2 then '''' else t.to_email end'),
    ('Discussion topics', 'board_topics', 't.project_id = $1 and lower(btrim(t.author_email)) = $2', 'author_name = ''Former member'', author_email = '''''),
    ('Discussion posts', 'board_posts', 't.project_id = $1 and lower(btrim(t.author_email)) = $2', 'author_name = ''Former member'', author_email = '''''),
    ('Discussion bans', 'board_bans', 't.project_id = $1 and lower(btrim(t.member_email)) = $2', 'member_name = ''Former member'', member_email = '''''),
    ('Meeting profiles', 'meeting_profiles', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'email = '''', display_name = ''Former attendee'', company = '''', title = '''', bio = '''', looking_for = ''{}'', interests = ''{}'', avatar_url = null, opted_in = false, hidden = true'),
    ('Memberships', 'membership_members', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'name = ''Erased'', email = '''', metadata = r(t.metadata)'),
    ('Group bookings', 'group_purchases', 't.project_id = $1 and lower(btrim(t.organizer_email)) = $2', 'organizer_name = ''Erased'', organizer_email = '''', metadata = r(t.metadata)'),
    ('Refund requests', 'refund_requests', 't.project_id = $1 and (lower(btrim(t.buyer_email)) = $2 or t.order_id = any ($3))', 'buyer_name = ''Erased'', buyer_email = '''', reason = '''', metadata = r(t.metadata)'),
    ('Refunds', 'order_refunds', 't.order_id = any ($3)', 'notes = '''', metadata = r(t.metadata)'),
    ('Order history', 'order_events', 't.order_id = any ($3) or (t.project_id = $1 and position($2 in lower(concat(t.summary, '' '', t.metadata::text))) > 0)', 'summary = coalesce(r(to_jsonb(t.summary)) #>> ''{}'', ''''), metadata = r(t.metadata)'),
    ('Payment plan', 'order_installments', 't.order_id = any ($3)', 'keep'),
    ('Invoices', 'order_invoices', 't.order_id = any ($3)', 'keep'),
    ('Partner account', 'affiliates', 't.project_id = $1 and lower(btrim(t.email)) = $2', 'keep'),
    ('Registrations', 'registrations', 't.id = any ($4)', 'name = ''Erased guest'', email = '''', phone = null, plus_ones = ''[]''::jsonb, dietary = null, accessibility = null, answers = ''{}''::jsonb, metadata = r(t.metadata, true)'),
    ('Orders', 'event_orders', 't.id = any ($3)', 'buyer_name = ''Erased guest'', buyer_email = '''', metadata = r(t.metadata, true)'),
    ('Contact record', 'contacts', 't.id = any ($5)', 'delete');
$$;
revoke all on function events.person_sources() from public, anon, authenticated;

create or replace function events.person_keys(p_project uuid, p_email text, out orders uuid[], out regs uuid[], out contacts uuid[], out names text[])
language sql stable set search_path = ''
as $$
  with o as (select x.id, x.buyer_name as name from events.event_orders x where lower(btrim(x.buyer_email)) = p_email
               and coalesce(x.project_id, (select e.project_id from events.events e where e.id = x.event_id)) = p_project),
       g as (select x.id, x.name from events.registrations x where lower(btrim(x.email)) = p_email
               and coalesce(x.project_id, (select e.project_id from events.events e where e.id = x.event_id)) = p_project),
       c as (select x.id, x.name from events.contacts x where lower(btrim(x.email)) = p_email and x.project_id = p_project),
       -- Someone who passed their ticket on has no order of their own any more.
       t as (select case when lower(btrim(x.from_email)) = p_email then x.from_name else x.to_name end as name from events.ticket_transfers x
              where x.project_id = p_project and p_email in (lower(btrim(x.from_email)), lower(btrim(x.to_email))))
  select coalesce((select array_agg(o.id) from o), '{}'), coalesce((select array_agg(g.id) from g), '{}'), coalesce((select array_agg(c.id) from c), '{}'),
    -- One-word names are left alone inside other text: "Rose" is also a table, a drink and a colour.
    coalesce((select array_agg(distinct lower(btrim(n.name))) from (select name from o union all select name from g union all select name from c union all select name from t) n where btrim(coalesce(n.name, '')) like '% %'), '{}');
$$;
revoke all on function events.person_keys(uuid, text) from public, anon, authenticated;

-- The signed-in caller's project and request, or an error.
create or replace function events.open_data_request(p_request uuid, p_permission text)
returns events.data_requests
language plpgsql security definer set search_path = ''
as $$
declare
  q events.data_requests;
begin
  select * into q from events.data_requests x where x.id = p_request and x.deleted_at is null for update;
  if not found or not events.can_access_project(q.project_id) then raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not events.rbac_allows(p_permission, q.project_id) then raise exception 'NOT_ALLOWED' using errcode = '42501'; end if;
  if q.status in ('Rejected') or q.metadata ? 'erasedAt' then raise exception 'REQUEST_CLOSED' using errcode = '23514'; end if;
  if btrim(coalesce(q.email, '')) !~ '^[^@\s]+@[^@\s]+$' then raise exception 'NO_EMAIL' using errcode = '22023'; end if;
  return q;
end;
$$;
revoke all on function events.open_data_request(uuid, text) from public, anon, authenticated;

-- Everything the project holds about the person a request names. With p_rows false, only how many records there are of each kind.
create or replace function events.export_person(p_request uuid, p_rows boolean default true)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  q events.data_requests := events.open_data_request(p_request, 'events.guests.view');
  k record;
  s record;
  v_email text := lower(btrim(q.email));
  v_n bigint;
  v_rows jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  select * into k from events.person_keys(q.project_id, v_email);
  for s in select * from events.person_sources() loop
    if to_regclass('events.' || s.tbl) is null then continue; end if;
    execute format($q$select count(*), case when $6 then coalesce(jsonb_agg((select jsonb_object_agg(f.key, f.value) from jsonb_each(jsonb_strip_nulls(to_jsonb(t))) f
        where f.key !~* '(token|hash|secret|lease|dedupe|stripe|payment_method|customer_id|provider_id|claimed)')), '[]'::jsonb) end
      from events.%I t where %s$q$, s.tbl, s.cond) into v_n, v_rows using q.project_id, v_email, k.orders, k.regs, k.contacts, p_rows;
    if v_n > 0 then
      v_out := v_out || (jsonb_build_object('section', s.section, 'count', v_n, 'keeps', s.erase = 'keep', 'deletes', s.erase = 'delete') || case when p_rows then jsonb_build_object('records', v_rows) else '{}'::jsonb end);
    end if;
  end loop;
  if p_rows then
    update events.data_requests set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('exportedAt', now(), 'exportedBy', auth.uid()),
      status = case when status = 'New' then 'In Progress' else status end where id = p_request;
  end if;
  return jsonb_build_object('email', q.email, 'sections', v_out, 'blocker', events.erase_blocker(q.project_id, v_email));
end;
$$;

-- Something still running that needs the person's details; it has to be ended first.
create or replace function events.erase_blocker(p_project uuid, p_email text)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from events.membership_members m where m.project_id = p_project and lower(btrim(m.email)) = p_email and m.deleted_at is null and m.status = 'Active'
                   and coalesce(m.expires_at, 'infinity') > now()) then 'membership'
    when exists (select 1 from events.order_installments i join events.event_orders o on o.id = i.order_id where i.project_id = p_project and lower(btrim(o.buyer_email)) = p_email
                   and i.status in ('scheduled', 'charging', 'failed')) then 'payment_plan'
    when exists (select 1 from events.ticket_transfers x where x.project_id = p_project and x.status in ('Awaiting payment', 'Pending')
                   and p_email in (lower(btrim(x.from_email)), lower(btrim(x.to_email)))) then 'transfer' end;
$$;
revoke all on function events.erase_blocker(uuid, text) from public, anon, authenticated;

-- Erases the person a request names and closes it. Bookings stay as nameless rows, because places, takings and tax records depend on them.
create or replace function events.erase_person(p_request uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  q events.data_requests := events.open_data_request(p_request, 'events.settings.manage');
  k record;
  s record;
  v_email text := lower(btrim(q.email));
  v_blocker text := events.erase_blocker(q.project_id, lower(btrim(q.email)));
  v_set text;
  v_n bigint;
  v_erased jsonb := '{}'::jsonb;
  v_kept jsonb := '{}'::jsonb;
begin
  if q.type <> 'Erasure' then raise exception 'NOT_ERASURE' using errcode = '22023'; end if;
  if v_blocker is not null then raise exception 'BLOCKED_BY' using errcode = '23514', detail = v_blocker; end if;
  select * into k from events.person_keys(q.project_id, v_email);

  -- Other people's bookings can name them as a plus-one or on a ticket.
  update events.registrations t set plus_ones = events.redact_json(t.plus_ones, v_email, k.names)
   where t.project_id = q.project_id and jsonb_typeof(t.plus_ones) = 'array' and position(v_email in lower(t.plus_ones::text)) > 0 and t.id <> all (k.regs);
  update events.event_orders t set metadata = events.redact_json(t.metadata, v_email, k.names)
   where t.project_id = q.project_id and position(v_email in lower(t.metadata::text)) > 0 and t.id <> all (k.orders);

  update events.board_topics t set last_reply_name = 'Former member' where t.project_id = q.project_id and lower(btrim(t.last_reply_name)) = any (k.names);

  for s in select * from events.person_sources() loop
    if to_regclass('events.' || s.tbl) is null then continue; end if;
    if s.erase = 'keep' then
      execute format('select count(*) from events.%I t where %s', s.tbl, s.cond) into v_n using q.project_id, v_email, k.orders, k.regs, k.contacts;
      if v_n > 0 then v_kept := v_kept || jsonb_build_object(s.section, v_n); end if;
      continue;
    elsif s.erase = 'delete' then
      execute format('delete from events.%I t where %s', s.tbl, s.cond) using q.project_id, v_email, k.orders, k.regs, k.contacts;
    else
      v_set := regexp_replace(regexp_replace(s.erase, '\mr\((t\.metadata), true\)', 'events.redact_json(\1, $2, $6, true)', 'g'), '\mr\((t\.metadata|to_jsonb\(t\.summary\))\)', 'events.redact_json(\1, $2, $6)', 'g');
      execute format('update events.%I t set %s where %s', s.tbl, v_set, s.cond) using q.project_id, v_email, k.orders, k.regs, k.contacts, k.names;
    end if;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object(s.section, v_n); end if;
  end loop;

  -- The request stays as proof, without the address it was about.
  perform set_config('events.erasing', 'on', true);
  update events.data_requests x set email = left(split_part(v_email, '@', 1), 1) || '***@' || split_part(v_email, '@', 2), contact_id = null, note = null, status = 'Completed', resolved_at = now(),
      metadata = coalesce(x.metadata, '{}'::jsonb) || jsonb_build_object('erasedAt', now(), 'erasedBy', auth.uid(), 'erased', v_erased, 'kept', v_kept)
   where x.id = p_request;
  update events.data_requests x set email = left(split_part(v_email, '@', 1), 1) || '***@' || split_part(v_email, '@', 2), contact_id = null, note = null
   where x.project_id = q.project_id and x.id <> p_request and lower(btrim(x.email)) = v_email and x.status in ('Completed', 'Rejected');
  perform set_config('events.erasing', '', true);
  return jsonb_build_object('erased', v_erased, 'kept', v_kept);
end;
$$;
revoke all on function events.export_person(uuid, boolean) from public, anon;
revoke all on function events.erase_person(uuid) from public, anon;
grant execute on function events.export_person(uuid, boolean) to authenticated, service_role;
grant execute on function events.erase_person(uuid) to authenticated, service_role;

-- "Completed" has to be true: an erasure is completed by erasing, an export by downloading the data.
create or replace function events.guard_data_request()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if coalesce(current_setting('events.erasing', true), '') = 'on' then return new; end if;
  if tg_op = 'UPDATE' and old.metadata ? 'erasedAt' and new.deleted_at is not distinct from old.deleted_at then
    raise exception 'This request is closed.' using errcode = '23514';
  end if;
  if new.status = 'Completed' and (tg_op = 'INSERT' or old.status is distinct from 'Completed') then
    if new.type = 'Erasure' then raise exception 'Erase their data to complete this request.' using errcode = '23514'; end if;
    if new.type = 'Export' and not (coalesce(new.metadata, '{}'::jsonb) ? 'exportedAt') then raise exception 'Download their data before completing this request.' using errcode = '23514'; end if;
  end if;
  return new;
end;
$$;
revoke all on function events.guard_data_request() from public, anon, authenticated;
drop trigger if exists data_requests_guard on events.data_requests;
create trigger data_requests_guard before insert or update on events.data_requests for each row execute function events.guard_data_request();

notify pgrst, 'reload schema';

-- @down
drop trigger if exists data_requests_guard on events.data_requests;
drop function if exists events.guard_data_request();
drop function if exists events.erase_person(uuid);
drop function if exists events.export_person(uuid, boolean);
drop function if exists events.erase_blocker(uuid, text);
drop function if exists events.open_data_request(uuid, text);
drop function if exists events.person_keys(uuid, text);
drop function if exists events.person_sources();
drop function if exists events.redact_json(jsonb, text, text[], boolean);
