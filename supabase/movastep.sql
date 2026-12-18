-- Apply AFTER progress.sql and review.sql. Additive migration. No writes to
-- auth.users, legacy progress, settings, or other accounts.
begin;
create table if not exists public.movastep_courses (
  user_id uuid not null references auth.users(id) on delete cascade deferrable initially immediate,
  course text not null check (course ~ '^[a-z]{2,3}(-[A-Za-z0-9]+)*$'),
  revision bigint not null default 0,
  document jsonb,
  updated_at timestamptz not null default now(),
  primary key(user_id,course)
);
alter table public.movastep_courses enable row level security;
revoke all on public.movastep_courses from public,anon,authenticated;

-- A read never creates a row. A stale write returns the current snapshot,
-- so the caller can rebase unsent changes and retry without blind replacement.
create or replace function public.movastep_sync(
  p_account uuid, p_course text, p_revision bigint default null, p_document jsonb default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  entry public.movastep_courses%rowtype;
  accepted boolean := false;
begin
  if uid is null or uid is distinct from p_account then
    raise exception 'Wrong account' using errcode = '42501';
  end if;
  if p_course is distinct from 'de' then
    raise exception 'Unsupported course' using errcode = '22023';
  end if;
  if p_document is not null then
    if p_revision is null or p_revision < 0 or octet_length(p_document::text) > 4000000
      or (p_document->'version') is distinct from '1'::jsonb
      or (p_document #>> '{preferences,pair,support}') is distinct from 'uk'
      or coalesce(p_document #>> '{preferences,ui}','') not in ('uk','ar','ru')
      or jsonb_typeof(p_document #> '{preferences,onboarded}') is distinct from 'boolean'
      or jsonb_typeof(p_document #> '{preferences,speed}') is distinct from 'number'
      or jsonb_typeof(p_document #> '{preferences,guided}') is distinct from 'number'
      or jsonb_typeof(p_document #> '{preferences,recall}') is distinct from 'number'
      or (p_document #>> '{preferences,guided}') !~ '^([1-9][0-9]?|100)$'
      or (p_document #>> '{preferences,recall}') !~ '^([1-9][0-9]?|100)$'
      or jsonb_typeof(p_document #> '{progress,groups}') is distinct from 'object'
      or (p_document #>> '{preferences,pair,target}') is distinct from p_course
      or jsonb_typeof(p_document #> '{progress,phases}') is distinct from 'object'
      or jsonb_typeof(p_document #> '{progress,words}') is distinct from 'object'
      or jsonb_typeof(p_document #> '{progress,readPasses}') is distinct from 'object'
    then raise exception 'Invalid progress' using errcode = '22023'; end if;
    insert into public.movastep_courses(user_id,course) values(uid,p_course)
      on conflict (user_id,course) do nothing;
    update public.movastep_courses set revision = revision + 1, document = p_document, updated_at = now()
      where user_id = uid and course = p_course and revision = p_revision
      returning * into entry;
    accepted := found;
  end if;
  if not accepted then
    select * into entry from public.movastep_courses where user_id = uid and course = p_course;
  end if;
  return jsonb_build_object('accepted',accepted,'revision',coalesce(entry.revision,0),
    'document',entry.document,'legacy',case when entry.document is null then public.oqaats_snapshot() end);
end;
$$;
revoke all on function public.movastep_sync(uuid,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.movastep_sync(uuid,text,bigint,jsonb) to authenticated;
commit;
