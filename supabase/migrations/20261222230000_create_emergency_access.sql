-- Emergency access: someone the user trusts can ask to read the vault. They get in only after the waiting
-- time the user chose, during which the user can refuse. What is stored here cannot open the vault on its
-- own: `wrapped` is the vault key encrypted with a key that exists only in the contact's link and inside
-- the encrypted vault.
create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  wrapped jsonb not null check (octet_length(wrapped::text) < 1000),
  -- Salt of the vault key in `wrapped`, to tell when the master password has changed since.
  key_salt text not null check (length(key_salt) < 100),
  wait_days integer not null check (wait_days between 1 and 90),
  created_at timestamptz not null default now(),
  requested_at timestamptz,
  opened_at timestamptz
);
create index emergency_contacts_user on public.emergency_contacts (user_id);

alter table public.emergency_contacts enable row level security;
create policy "Users manage own emergency contacts" on public.emergency_contacts
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.emergency_contacts from anon, authenticated;
grant select (id, name, key_salt, wait_days, created_at, requested_at, opened_at),
  insert (id, name, token_hash, wrapped, key_salt, wait_days), update (wrapped, key_salt), delete
  on public.emergency_contacts to authenticated;

create or replace function private.limit_emergency_contacts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.emergency_contacts where user_id = new.user_id) >= 5 then
    raise exception 'too_many_contacts' using errcode = 'PT400';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_emergency_contacts() from public, anon, authenticated;
create trigger emergency_contacts_limit before insert on public.emergency_contacts
  for each row execute function private.limit_emergency_contacts();

create or replace function private.emergency_contact(p_token text)
returns public.emergency_contacts
language plpgsql
security definer
set search_path = ''
as $$
declare
  contact public.emergency_contacts;
begin
  select * into contact from public.emergency_contacts
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') for update;
  if contact.id is null then
    raise exception 'invalid_link' using errcode = 'PT404';
  end if;
  return contact;
end;
$$;
revoke execute on function private.emergency_contact(text) from public, anon, authenticated;

create or replace function public.emergency_status(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  contact public.emergency_contacts := private.emergency_contact(p_token);
begin
  return jsonb_build_object('wait_days', contact.wait_days, 'requested_at', contact.requested_at,
    'available_at', contact.requested_at + make_interval(days => contact.wait_days),
    'ready', coalesce(contact.requested_at + make_interval(days => contact.wait_days) <= now(), false));
end;
$$;

-- Starts the waiting time and tells the user, through the reminders that already send notifications.
create or replace function public.emergency_request(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  contact public.emergency_contacts := private.emergency_contact(p_token);
begin
  if contact.requested_at is null then
    update public.emergency_contacts set requested_at = now() where id = contact.id;
    insert into public.assistant_items (user_id, kind, title, body, due_at)
    values (contact.user_id, 'reminder', 'Someone asked for emergency access to your vault',
      'If you did not expect this, open OneVault and refuse it.', now() + interval '1 minute');
  end if;
  return public.emergency_status(p_token);
end;
$$;

create or replace function public.emergency_open(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  contact public.emergency_contacts := private.emergency_contact(p_token);
  vault public.vaults;
begin
  if contact.requested_at is null or contact.requested_at + make_interval(days => contact.wait_days) > now() then
    raise exception 'not_yet' using errcode = 'PT403';
  end if;
  select * into vault from public.vaults where user_id = contact.user_id;
  update public.emergency_contacts set opened_at = now() where id = contact.id;
  return jsonb_build_object('wrapped', contact.wrapped, 'payload', vault.payload);
end;
$$;

-- Ends a request, and any access already given. The contact can ask again, which starts a new waiting time.
create or replace function public.emergency_refuse(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.emergency_contacts set requested_at = null, opened_at = null where id = p_id and user_id = auth.uid();
$$;

revoke execute on function public.emergency_status(text), public.emergency_request(text), public.emergency_open(text), public.emergency_refuse(uuid)
  from public, anon, authenticated;
grant execute on function public.emergency_status(text), public.emergency_request(text), public.emergency_open(text) to anon;
grant execute on function public.emergency_refuse(uuid) to authenticated;
