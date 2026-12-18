-- One encrypted vault per user. The server only ever sees ciphertext.
create table public.vaults (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  kdf jsonb not null,
  payload jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  constraint payload_size check (octet_length(payload::text) < 5000000)
);

alter table public.vaults enable row level security;

create policy "Users read own vault" on public.vaults
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users insert own vault" on public.vaults
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users update own vault" on public.vaults
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own vault" on public.vaults
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.vaults from anon;

-- Optimistic-concurrency save: fails with revision_conflict if another device wrote first.
create or replace function public.save_vault(p_kdf jsonb, p_payload jsonb, p_expected_revision bigint)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_revision bigint;
begin
  if p_expected_revision = 0 then
    insert into public.vaults (user_id, kdf, payload, revision)
    values (auth.uid(), p_kdf, p_payload, 1)
    on conflict (user_id) do nothing
    returning revision into new_revision;
  else
    update public.vaults
       set kdf = p_kdf, payload = p_payload, revision = revision + 1, updated_at = now()
     where user_id = auth.uid() and revision = p_expected_revision
    returning revision into new_revision;
  end if;

  if new_revision is null then
    -- PTxyz SQLSTATEs make PostgREST respond with HTTP status xyz.
    raise exception 'revision_conflict' using errcode = 'PT409';
  end if;
  return new_revision;
end;
$$;

revoke execute on function public.save_vault(jsonb, jsonb, bigint) from public, anon;
grant execute on function public.save_vault(jsonb, jsonb, bigint) to authenticated;

-- Lets a signed-in user permanently delete their own account (and, via cascade, their vault).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
