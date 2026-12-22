-- Lets AI assistants (Claude, ChatGPT) work with a separate list of notes and reminders.
--
-- An assistant only ever holds a random link token. That token is accepted by the assistant_*
-- functions below and by nothing else, so it cannot reach the vault, images or the account.

-- One row per connected assistant. Only a hash of the token is stored.
create table public.assistant_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index assistant_links_user on public.assistant_links (user_id);

-- The shared list. NOT end-to-end encrypted: assistants have to be able to read it.
create table public.assistant_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('note', 'reminder')),
  title text not null check (length(title) between 1 and 200),
  body text not null default '' check (length(body) <= 20000),
  due_at timestamptz,
  done boolean not null default false,
  -- Name of the assistant that made the last change; null when it was the user.
  changed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Deleted items can be restored for 30 days, whoever deleted them.
  deleted_at timestamptz
);
create index assistant_items_user on public.assistant_items (user_id);

-- Public half of the key that seals private drops. The private half is inside the encrypted vault.
create table public.assistant_keys (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  public_key jsonb not null check (octet_length(public_key::text) < 1000)
);

-- Notes sealed for the vault, waiting for the user's app to collect them.
create table public.assistant_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  sealed jsonb not null check (octet_length(sealed::text) < 100000),
  created_at timestamptz not null default now()
);
create index assistant_inbox_user on public.assistant_inbox (user_id);

alter table public.assistant_links enable row level security;
alter table public.assistant_items enable row level security;
alter table public.assistant_keys enable row level security;
alter table public.assistant_inbox enable row level security;

create policy "Users manage own links" on public.assistant_links
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users manage own items" on public.assistant_items
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users manage own key" on public.assistant_keys
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users manage own inbox" on public.assistant_inbox
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.assistant_links, public.assistant_items, public.assistant_keys, public.assistant_inbox from anon, authenticated;
grant select (id, name, created_at, last_used_at), insert (name, token_hash), delete on public.assistant_links to authenticated;
grant select, delete, insert (kind, title, body, due_at), update (title, body, due_at, done, changed_by, updated_at, deleted_at) on public.assistant_items to authenticated;
grant select, insert (public_key), update (public_key) on public.assistant_keys to authenticated;
grant select, delete on public.assistant_inbox to authenticated;

-- Not exposed through the API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.assistant_link(p_token text)
returns public.assistant_links
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links;
begin
  update public.assistant_links set last_used_at = now()
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  returning * into link;
  if link.id is null then
    raise exception 'invalid_link' using errcode = 'PT401';
  end if;
  return link;
end;
$$;
revoke execute on function private.assistant_link(text) from public, anon, authenticated;

create or replace function public.assistant_check(p_token text)
returns text
language sql
security definer
set search_path = ''
as $$ select (private.assistant_link(p_token)).name $$;

create or replace function public.assistant_list(p_token text)
returns table (id uuid, kind text, title text, body text, due_at timestamptz, done boolean, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  return query
    select i.id, i.kind, i.title, i.body, i.due_at, i.done, i.updated_at
      from public.assistant_items i
     where i.user_id = link.user_id and i.deleted_at is null
     order by i.done, i.due_at nulls last, i.updated_at desc
     limit 1000;
end;
$$;

create or replace function public.assistant_add(p_token text, p_kind text, p_title text, p_body text, p_due_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
  new_id uuid;
begin
  if (select count(*) from public.assistant_items where user_id = link.user_id) >= 1000 then
    raise exception 'list_full' using errcode = 'PT400';
  end if;
  insert into public.assistant_items (user_id, kind, title, body, due_at, changed_by)
  values (link.user_id, p_kind, p_title, coalesce(p_body, ''), p_due_at, link.name)
  returning id into new_id;
  return new_id;
end;
$$;

-- Null leaves a value as it is. Returns false when there is no such item.
create or replace function public.assistant_update(
  p_token text, p_id uuid, p_title text default null, p_body text default null,
  p_due_at timestamptz default null, p_clear_due boolean default false, p_done boolean default null, p_delete boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  update public.assistant_items
     set title = coalesce(p_title, title),
         body = coalesce(p_body, body),
         due_at = case when p_clear_due then null else coalesce(p_due_at, due_at) end,
         done = coalesce(p_done, done),
         deleted_at = case when p_delete then now() end,
         changed_by = link.name,
         updated_at = now()
   where id = p_id and user_id = link.user_id and deleted_at is null;
  return found;
end;
$$;

create or replace function public.assistant_drop_key(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  return (select public_key from public.assistant_keys where user_id = link.user_id);
end;
$$;

create or replace function public.assistant_drop(p_token text, p_sealed jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  if (select count(*) from public.assistant_inbox where user_id = link.user_id) >= 200 then
    raise exception 'inbox_full' using errcode = 'PT400';
  end if;
  insert into public.assistant_inbox (user_id, sealed) values (link.user_id, p_sealed);
end;
$$;

revoke execute on function
  public.assistant_check(text), public.assistant_list(text), public.assistant_add(text, text, text, text, timestamptz),
  public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean),
  public.assistant_drop_key(text), public.assistant_drop(text, jsonb)
from public, authenticated;
grant execute on function
  public.assistant_check(text), public.assistant_list(text), public.assistant_add(text, text, text, text, timestamptz),
  public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean),
  public.assistant_drop_key(text), public.assistant_drop(text, jsonb)
to anon;
