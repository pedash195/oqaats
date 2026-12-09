begin;

create table if not exists public.oqaats_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  guided integer not null default 10 check (guided between 1 and 100),
  recall integer not null default 10 check (recall between 1 and 100)
);

create table if not exists public.oqaats_word_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  word_id text not null check (length(word_id) between 1 and 256),
  stage text not null default 'guided' check (stage in ('guided', 'recall', 'learned')),
  streak integer not null default 0 check (streak between 0 and 100),
  revision integer not null default 0,
  primary key (user_id, word_id)
);

alter table public.oqaats_settings enable row level security;
alter table public.oqaats_word_progress enable row level security;
revoke all on public.oqaats_settings, public.oqaats_word_progress from public, anon, authenticated;
grant select, insert, update on public.oqaats_settings to authenticated;
grant select on public.oqaats_word_progress to authenticated;

drop policy if exists oqaats_own_settings on public.oqaats_settings;
create policy oqaats_own_settings on public.oqaats_settings for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists oqaats_own_words on public.oqaats_word_progress;
create policy oqaats_own_words on public.oqaats_word_progress for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.oqaats_snapshot()
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'targets', (select jsonb_build_object('guided', guided, 'recall', recall)
      from public.oqaats_settings where user_id = (select auth.uid())),
    'words', coalesce((select jsonb_object_agg(word_id,
      jsonb_build_object('stage', stage, 'streak', streak, 'revision', revision))
      from public.oqaats_word_progress where user_id = (select auth.uid())), '{}'::jsonb)
  );
$$;

create or replace function public.oqaats_save_attempt(
  p_account uuid, p_word_id text, p_stage text, p_revision integer, p_correct boolean
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  account uuid := auth.uid();
  entry public.oqaats_word_progress%rowtype;
  target integer;
  accepted boolean;
begin
  if account is null or account is distinct from p_account then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_word_id is null or length(p_word_id) not between 1 and 256
    or p_stage is null or p_stage not in ('guided', 'recall')
    or p_revision is null or p_revision < 0 or p_correct is null then
    raise exception 'Invalid attempt' using errcode = '22023';
  end if;

  insert into public.oqaats_word_progress (user_id, word_id) values (account, p_word_id)
    on conflict (user_id, word_id) do nothing;
  select * into entry from public.oqaats_word_progress
    where user_id = account and word_id = p_word_id for update;

  accepted := entry.stage = p_stage and entry.revision = p_revision;
  if accepted then
    select case p_stage when 'guided' then guided else recall end into target
      from public.oqaats_settings where user_id = account;
    entry.streak := case when p_correct then entry.streak + 1 else 0 end;
    if entry.streak >= coalesce(target, 10) then
      entry.stage := case p_stage when 'guided' then 'recall' else 'learned' end;
      entry.streak := 0;
    end if;
    update public.oqaats_word_progress
      set stage = entry.stage, streak = entry.streak, revision = entry.revision + 1
      where user_id = account and word_id = p_word_id
      returning * into entry;
  end if;

  return jsonb_build_object('accepted', accepted, 'stage', entry.stage,
    'streak', entry.streak, 'revision', entry.revision, 'target', coalesce(target, 10));
end;
$$;

revoke all on function public.oqaats_snapshot() from public, anon, authenticated;
revoke all on function public.oqaats_save_attempt(uuid, text, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.oqaats_snapshot() to authenticated;
grant execute on function public.oqaats_save_attempt(uuid, text, text, integer, boolean) to authenticated;

commit;
