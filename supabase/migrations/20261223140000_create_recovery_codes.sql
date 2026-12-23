-- Recovery code: lets the user back in after forgetting the master password. The code itself never reaches
-- the server. It gives two things: a token, of which only a hash is stored here, and a key that opens
-- `locked_key`. That in turn opens `sealed`, which holds the sign-in secret and the vault key. So nothing in
-- this table, nor the whole database, can open a vault or sign in without the code.
create table public.recovery_codes (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  locked_key jsonb not null check (octet_length(locked_key::text) < 2000),
  sealed jsonb not null check (octet_length(sealed::text) < 4000),
  -- Salt of the vault key in `sealed`, to tell when the master password has changed since.
  key_salt text not null check (length(key_salt) < 100),
  created_at timestamptz not null default now(),
  opened_at timestamptz
);

alter table public.recovery_codes enable row level security;
create policy "Users read own recovery code" on public.recovery_codes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users delete own recovery code" on public.recovery_codes
  for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.recovery_codes from anon, authenticated;
grant select (user_id, id, key_salt, created_at, opened_at), delete on public.recovery_codes to authenticated;

-- One code per user: a new one replaces the old one in a single step.
create or replace function public.set_recovery_code(p_id uuid, p_token_hash text, p_locked_key jsonb, p_sealed jsonb, p_key_salt text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
  insert into public.recovery_codes (user_id, id, token_hash, locked_key, sealed, key_salt)
  values (auth.uid(), p_id, p_token_hash, p_locked_key, p_sealed, p_key_salt)
  on conflict (user_id) do update
    set id = excluded.id, token_hash = excluded.token_hash, locked_key = excluded.locked_key, sealed = excluded.sealed,
        key_salt = excluded.key_salt, created_at = now(), opened_at = null;
end;
$$;

-- Keeps the same code working when the master password changes. False if the code was replaced or turned off.
create or replace function public.reseal_recovery_code(p_id uuid, p_sealed jsonb, p_key_salt text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.recovery_codes set sealed = p_sealed, key_salt = p_key_salt where user_id = auth.uid() and id = p_id;
  return found;
end;
$$;

-- Used without signing in, by someone who has the code. Tells the user, through the reminders that already
-- send notifications, at most once an hour.
create or replace function public.recovery_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  code public.recovery_codes;
begin
  select * into code from public.recovery_codes
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;
  if code.user_id is null then
    raise exception 'invalid_code' using errcode = 'PT404';
  end if;
  if code.opened_at is null or code.opened_at < now() - interval '1 hour' then
    update public.recovery_codes set opened_at = now() where user_id = code.user_id;
    begin
      insert into public.assistant_items (user_id, kind, title, body, due_at)
      values (code.user_id, 'reminder', 'Your OneVault recovery code was used',
        'If this was not you, change your master password now, then make a new recovery code in Settings.', now() + interval '1 minute');
    exception when others then
      null; -- A full reminder list must not keep the user out of their vault.
    end;
  end if;
  return jsonb_build_object('id', code.id, 'locked_key', code.locked_key, 'sealed', code.sealed);
end;
$$;

revoke execute on function public.set_recovery_code(uuid, text, jsonb, jsonb, text), public.reseal_recovery_code(uuid, jsonb, text), public.recovery_open(text)
  from public, anon, authenticated;
grant execute on function public.set_recovery_code(uuid, text, jsonb, jsonb, text), public.reseal_recovery_code(uuid, jsonb, text) to authenticated;
grant execute on function public.recovery_open(text) to anon;
