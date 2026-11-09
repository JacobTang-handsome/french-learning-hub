begin;

create table public.personal_progress (
  card_id text primary key,
  record jsonb not null,
  updated_ms bigint not null check (updated_ms >= 0)
);

alter table public.personal_progress enable row level security;
revoke all on public.personal_progress from public, anon, authenticated;
grant select, insert, update on public.personal_progress to service_role;

create function public.merge_personal_progress(p_progress jsonb)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
begin
  insert into public.personal_progress (card_id, record, updated_ms)
  select key, value, (value->>'updatedAt')::bigint
  from jsonb_each(p_progress)
  order by key
  on conflict (card_id) do update
  set record = excluded.record, updated_ms = excluded.updated_ms
  where personal_progress.updated_ms < excluded.updated_ms;

  return coalesce((select jsonb_object_agg(card_id, record) from public.personal_progress), '{}'::jsonb);
end;
$$;

revoke all on function public.merge_personal_progress(jsonb) from public, anon, authenticated;
grant execute on function public.merge_personal_progress(jsonb) to service_role;

commit;
