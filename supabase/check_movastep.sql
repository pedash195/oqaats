-- Only synthetic IDs. The deferred FK guarantees a failed commit even if
-- rollback is accidentally omitted. No real account or Auth row is touched.
begin;
set constraints public.movastep_courses_user_id_fkey deferred;
set local role authenticated;
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  sample jsonb := '{"version":1,"preferences":{"ui":"uk","pair":{"support":"uk","target":"de"},"guided":10,"recall":10,"onboarded":true,"speed":0.96},"progress":{"phases":{"A1-0":1},"groups":{},"words":{},"readPasses":{}}}';
  reply jsonb;
begin
  perform set_config('request.jwt.claim.sub', a::text, true);
  reply := public.movastep_sync(a,'de');
  if (reply->>'revision')::int is distinct from 0 or reply->'legacy'->'words' is distinct from '{}'::jsonb then
    raise exception 'Initial import failed';
  end if;
  reply := public.movastep_sync(a,'de',0,sample);
  if reply->'document' is distinct from sample or (reply->>'accepted')::boolean is not true then
    raise exception 'Insert failed';
  end if;
  reply := public.movastep_sync(a,'de',0,jsonb_set(sample,'{progress,phases,A1-0}','2'));
  if reply->'document' is distinct from sample or (reply->>'accepted')::boolean is not false then
    raise exception 'Stale write accepted';
  end if;
  reply := public.movastep_sync(a,'de',1,jsonb_set(sample,'{progress,phases,A1-0}','2'));
  if (reply->>'revision')::int is distinct from 2 or (reply #>> '{document,progress,phases,A1-0}') is distinct from '2' then
    raise exception 'Update failed';
  end if;
  perform set_config('request.jwt.claim.sub', b::text, true);
  begin
    perform public.movastep_sync(a,'de');
    raise exception 'Cross-account read allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.movastep_sync(a,'de',2,sample);
    raise exception 'Cross-account write allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.movastep_courses;
    raise exception 'Direct table read allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
