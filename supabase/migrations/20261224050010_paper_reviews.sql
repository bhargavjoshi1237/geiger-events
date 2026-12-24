-- @up
-- Several people can review one talk proposal. Each opens their proposals from a personal link and gives a score and a comment. The decision stays with the team.
create table if not exists events.paper_reviewers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null default '' check (length(name) <= 200),
  email text not null check (email <> '' and email = lower(btrim(email)) and length(email) <= 254),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, email)
);

create table if not exists events.paper_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  paper_id uuid not null references events.conference_records(id) on delete cascade,
  reviewer_id uuid not null references events.paper_reviewers(id) on delete cascade,
  score smallint check (score between 1 and 5),
  comment text not null default '' check (length(comment) <= 4000),
  -- When the reviewer was emailed about this proposal, and when they last saved a score.
  told_at timestamptz,
  scored_at timestamptz,
  created_at timestamptz not null default now(),
  unique (paper_id, reviewer_id)
);
create index if not exists paper_reviews_reviewer_idx on events.paper_reviews (reviewer_id);
create index if not exists paper_reviews_project_idx on events.paper_reviews (project_id, paper_id);

-- The team reads them. Only the server writes, so nobody can change somebody else's score.
alter table events.paper_reviewers enable row level security;
alter table events.paper_reviews enable row level security;
drop policy if exists paper_reviewers_member_read on events.paper_reviewers;
create policy paper_reviewers_member_read on events.paper_reviewers for select to authenticated using (events.can_access_project(project_id));
drop policy if exists paper_reviews_member_read on events.paper_reviews;
create policy paper_reviews_member_read on events.paper_reviews for select to authenticated using (events.can_access_project(project_id));
revoke all on events.paper_reviewers, events.paper_reviews from public, anon, authenticated;
grant select on events.paper_reviewers, events.paper_reviews to authenticated;
grant all on events.paper_reviewers, events.paper_reviews to service_role;

alter table events.conference_links drop constraint if exists conference_links_kind_check;
alter table events.conference_links add constraint conference_links_kind_check check (kind in ('speaker', 'partner', 'paper', 'affiliate', 'reviewer'));

-- Gives a reviewer one proposal, or every open one when no proposal is named. Never their own, and never one that's withdrawn or decided.
create or replace function events.assign_paper_reviewer(p_reviewer uuid, p_paper uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_reviewer events.paper_reviewers;
  v_papers uuid[];
begin
  select * into v_reviewer from events.paper_reviewers where id = p_reviewer;
  if not found then return jsonb_build_object('error', 'reviewer'); end if;
  with added as (
    insert into events.paper_reviews (project_id, paper_id, reviewer_id)
    select r.project_id, r.id, v_reviewer.id from events.conference_records r
     where r.project_id = v_reviewer.project_id and r.module = 'paper' and r.deleted_at is null
       and (r.id = p_paper or (p_paper is null and r.status in ('Submitted', 'Under review')))
       and r.status <> 'Withdrawn' and coalesce(r.config ->> 'decision', '') = ''
       and lower(btrim(coalesce(r.config ->> 'email', ''))) <> v_reviewer.email
    on conflict (paper_id, reviewer_id) do nothing
    returning paper_id
  )
  select array_agg(a.paper_id) into v_papers from added a;
  update events.conference_records r set status = 'Under review' where r.id = any (v_papers) and r.status = 'Submitted';
  return jsonb_build_object('added', coalesce(cardinality(v_papers), 0));
end;
$$;

create or replace function events.paper_scores(p_project uuid)
returns table (paper_id uuid, asked bigint, scored bigint, average numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (coalesce(auth.role(), '') = 'service_role' or events.can_access_project(p_project)) then return; end if;
  return query select v.paper_id, count(*), count(v.score), round(avg(v.score), 1) from events.paper_reviews v where v.project_id = p_project group by v.paper_id;
end;
$$;

revoke all on function events.assign_paper_reviewer(uuid, uuid), events.paper_scores(uuid) from public, anon, authenticated;
grant execute on function events.assign_paper_reviewer(uuid, uuid), events.paper_scores(uuid) to service_role;
grant execute on function events.paper_scores(uuid) to authenticated;

notify pgrst, 'reload schema';

-- @down
drop function if exists events.paper_scores(uuid);
drop function if exists events.assign_paper_reviewer(uuid, uuid);
delete from events.conference_links where kind = 'reviewer';
alter table events.conference_links drop constraint if exists conference_links_kind_check;
alter table events.conference_links add constraint conference_links_kind_check check (kind in ('speaker', 'partner', 'paper', 'affiliate'));
drop table if exists events.paper_reviews;
drop table if exists events.paper_reviewers;
notify pgrst, 'reload schema';
