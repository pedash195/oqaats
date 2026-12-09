begin;

alter table public.oqaats_word_progress
  add column if not exists review_step integer not null default 0 check (review_step between 0 and 4),
  add column if not exists review_due_at timestamptz;

update public.oqaats_word_progress
  set review_due_at = now()
  where stage = 'learned' and review_due_at is null;

create or replace function public.oqaats_schedule_new_review()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.stage = 'learned' and old.stage <> 'learned' then
    new.review_step := 0;
    new.review_due_at := now() + interval '24 hours';
  end if;
  return new;
end;
$$;

drop trigger if exists oqaats_schedule_new_review on public.oqaats_word_progress;
create trigger oqaats_schedule_new_review
  before update of stage on public.oqaats_word_progress
  for each row execute function public.oqaats_schedule_new_review();

create or replace function public.oqaats_snapshot()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'targets', (select jsonb_build_object('guided', guided, 'recall', recall)
      from public.oqaats_settings where user_id = (select auth.uid())),
    'words', coalesce((select jsonb_object_agg(word_id, jsonb_build_object(
      'stage', stage, 'streak', streak, 'revision', revision,
      'reviewStep', review_step, 'reviewDueAt', review_due_at))
      from public.oqaats_word_progress where user_id = (select auth.uid())), '{}'::jsonb)
  );
$$;

create or replace function public.oqaats_save_review(
  p_account uuid, p_word_id text, p_correct boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  account uuid := auth.uid();
  entry public.oqaats_word_progress%rowtype;
begin
  if account is null or account is distinct from p_account then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_correct is null then
    raise exception 'Invalid answer' using errcode = '22023';
  end if;
  update public.oqaats_word_progress
  set review_step = case when p_correct then least(review_step + 1, 4) else 0 end,
      review_due_at = now() + interval '24 hours' *
        case when p_correct then (array[3,7,14,30,30])[review_step + 1] else 1 end
  where user_id = account and word_id = p_word_id and stage = 'learned'
    and review_due_at <= now()
  returning * into entry;
  if not found then return null; end if;
  return jsonb_build_object('reviewStep', entry.review_step, 'reviewDueAt', entry.review_due_at);
end;
$$;

revoke all on function public.oqaats_schedule_new_review() from public, anon, authenticated;
revoke all on function public.oqaats_save_review(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.oqaats_save_review(uuid, text, boolean) to authenticated;

commit;
