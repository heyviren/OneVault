-- Rules that keep data recoverable whatever the app or an assistant does. They live here, not in the
-- app, so a bug or a change in the front end cannot get round them.

-- 1. Vault backups -----------------------------------------------------------------------------------
-- Every save keeps the version it replaces, still encrypted. The app can read these but not change them.
create table private.vault_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kdf jsonb not null,
  payload jsonb not null,
  -- When this version was saved, and when it was replaced.
  saved_at timestamptz not null,
  replaced_at timestamptz not null default clock_timestamp()
);
create index vault_history_user on private.vault_history (user_id, replaced_at desc);

create or replace function private.keep_vault_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.vault_history (user_id, kdf, payload, saved_at)
  values (old.user_id, old.kdf, old.payload, old.updated_at);
  -- Keep the last 10, plus the first of each day for 30 days. The first of a day is how the vault was
  -- before that day's changes, so saving many times in a row cannot push it out.
  delete from private.vault_history h
   where h.user_id = old.user_id
     and h.id not in (select r.id from private.vault_history r where r.user_id = old.user_id order by r.replaced_at desc limit 10)
     and h.id not in (
       select distinct on (d.replaced_at::date) d.id from private.vault_history d
        where d.user_id = old.user_id and d.replaced_at > now() - interval '30 days'
        order by d.replaced_at::date, d.replaced_at
     );
  return null;
end;
$$;
revoke execute on function private.keep_vault_version() from public, anon, authenticated;

create trigger vaults_keep_version after update on public.vaults
  for each row when (old.payload is distinct from new.payload)
  execute function private.keep_vault_version();

create or replace function public.list_vault_backups()
returns table (id uuid, saved_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$ select h.id, h.saved_at from private.vault_history h where h.user_id = auth.uid() order by h.replaced_at desc $$;

create or replace function public.get_vault_backup(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select jsonb_build_object('kdf', h.kdf, 'payload', h.payload) from private.vault_history h where h.id = p_id and h.user_id = auth.uid() $$;

revoke execute on function public.list_vault_backups(), public.get_vault_backup(uuid) from public, anon;
grant execute on function public.list_vault_backups(), public.get_vault_backup(uuid) to authenticated;

-- The vault can only be changed through save_vault, never deleted or overwritten directly.
revoke all on public.vaults from authenticated;
grant select on public.vaults to authenticated;

create or replace function public.save_vault(p_kdf jsonb, p_payload jsonb, p_expected_revision bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_revision bigint;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = 'PT401';
  end if;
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

-- Deleting the account needs the master password again, so app code alone cannot do it.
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
  if not exists (
    select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
     where a ->> 'method' = 'password' and (a ->> 'timestamp')::numeric > extract(epoch from now()) - 300
  ) then
    raise exception 'sign_in_again' using errcode = 'PT403';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

-- 2. Images -----------------------------------------------------------------------------------------
-- The app can only put images in the trash. They are removed 30 days later.
alter table public.vault_images add column deleted_at timestamptz;
revoke delete on public.vault_images from authenticated;
drop policy "Users delete own images" on public.vault_images;
create policy "Users trash own images" on public.vault_images
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant update (deleted_at) on public.vault_images to authenticated;

-- At most 100 MB in use, and 200 MB including the trash.
create or replace function public.check_image_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select coalesce(sum(size) filter (where deleted_at is null), 0) > 100000000 - octet_length(new.data)
          or coalesce(sum(size), 0) > 200000000 - octet_length(new.data)
        from public.vault_images where user_id = new.user_id) then
    raise exception 'image_quota';
  end if;
  return new;
end;
$$;

-- 3. Reminders and shared notes ---------------------------------------------------------------------
alter table public.assistant_links
  add column can_add boolean not null default true,
  add column can_edit boolean not null default true,
  add column can_delete boolean not null default true,
  add constraint assistant_links_owner unique (user_id, id);
grant select (can_add, can_edit, can_delete), update (can_add, can_edit, can_delete) on public.assistant_links to authenticated;

alter table public.assistant_items
  -- The assistant that should bring this up; must be one of the same user's links.
  add column assigned_link uuid,
  -- How long before due_at to send a notification; null sends none.
  add column notify_minutes integer default 0 check (notify_minutes between 0 and 10080),
  add column notified_at timestamptz,
  add constraint assistant_items_assigned foreign key (user_id, assigned_link)
    references public.assistant_links (user_id, id) on delete set null (assigned_link);
create index assistant_items_assigned on public.assistant_items (user_id, assigned_link) where assigned_link is not null;
create index assistant_items_due on public.assistant_items (due_at) where notified_at is null and not done and deleted_at is null;
-- Nothing that was already due should send a notification now.
update public.assistant_items set notified_at = now() where due_at <= now();
grant insert (assigned_link, notify_minutes), update (assigned_link, notify_minutes) on public.assistant_items to authenticated;

create or replace function private.reset_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.notified_at := case when new.due_at <= now() then now() end;
  return new;
end;
$$;
revoke execute on function private.reset_notification() from public, anon, authenticated;
create trigger assistant_items_new before insert on public.assistant_items
  for each row execute function private.reset_notification();
create trigger assistant_items_moved before update on public.assistant_items
  for each row when (old.due_at is distinct from new.due_at or old.notify_minutes is distinct from new.notify_minutes)
  execute function private.reset_notification();

-- Permanent deletion only works on named items that are already in the trash.
revoke delete on public.assistant_items from authenticated;
create or replace function public.delete_items_forever(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  if cardinality(p_ids) > 100 then
    raise exception 'too_many' using errcode = 'PT400';
  end if;
  delete from public.assistant_items where user_id = auth.uid() and id = any (p_ids) and deleted_at is not null;
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke execute on function public.delete_items_forever(uuid[]) from public, anon;
grant execute on function public.delete_items_forever(uuid[]) to authenticated;

-- 4. Limits for assistants --------------------------------------------------------------------------
create table private.assistant_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default current_date,
  edits integer not null default 0,
  deletes integer not null default 0,
  primary key (user_id, day)
);

-- All of a user's assistants together: 10 deletions and 200 edits a day.
create or replace function private.count_assistant_change(p_user uuid, p_delete boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  used private.assistant_usage;
begin
  insert into private.assistant_usage as u (user_id, edits, deletes)
  values (p_user, (not p_delete)::int, p_delete::int)
  on conflict (user_id, day) do update set edits = u.edits + excluded.edits, deletes = u.deletes + excluded.deletes
  returning * into used;
  if used.deletes > 10 then
    raise exception 'delete_limit' using errcode = 'PT429';
  elsif used.edits > 200 then
    raise exception 'edit_limit' using errcode = 'PT429';
  end if;
end;
$$;
revoke execute on function private.count_assistant_change(uuid, boolean) from public, anon, authenticated;

create or replace function private.assistant_must(p_allowed boolean, p_what text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not p_allowed then
    raise exception 'not_allowed_%', p_what using errcode = 'PT403';
  end if;
end;
$$;
revoke execute on function private.assistant_must(boolean, text) from public, anon, authenticated;

-- 5. Assistant functions, now checking permissions --------------------------------------------------
drop function public.assistant_list(text);
create function public.assistant_list(p_token text, p_trash boolean default false)
returns table (id uuid, kind text, title text, body text, due_at timestamptz, done boolean, updated_at timestamptz, notify_minutes integer, assigned_to_you boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  return query
    select i.id, i.kind, i.title, i.body, i.due_at, i.done, i.updated_at, i.notify_minutes, i.assigned_link is not distinct from link.id
      from public.assistant_items i
     where i.user_id = link.user_id and (i.deleted_at is not null) = p_trash
     order by i.done, i.due_at nulls last, i.updated_at desc
     limit 1000;
end;
$$;

drop function public.assistant_add(text, text, text, text, timestamptz);
create function public.assistant_add(p_token text, p_kind text, p_title text, p_body text, p_due_at timestamptz, p_notify_minutes integer default 0)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
  new_id uuid;
begin
  perform private.assistant_must(link.can_add, 'add');
  if (select count(*) from public.assistant_items where user_id = link.user_id and deleted_at is null) >= 1000 then
    raise exception 'list_full' using errcode = 'PT400';
  end if;
  insert into public.assistant_items (user_id, kind, title, body, due_at, changed_by, notify_minutes, assigned_link)
  values (link.user_id, p_kind, p_title, coalesce(p_body, ''), p_due_at, link.name, p_notify_minutes, case when p_kind = 'reminder' then link.id end)
  returning id into new_id;
  return new_id;
end;
$$;

-- Null leaves a value as it is. Returns false when there is no such item.
drop function public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean);
create function public.assistant_update(
  p_token text, p_id uuid, p_title text default null, p_body text default null,
  p_due_at timestamptz default null, p_clear_due boolean default false, p_done boolean default null, p_delete boolean default false,
  p_notify_minutes integer default null, p_no_notify boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
  old public.assistant_items;
begin
  if p_delete then
    perform private.assistant_must(link.can_delete, 'delete');
  else
    perform private.assistant_must(link.can_edit, 'edit');
  end if;
  select * into old from public.assistant_items
   where id = p_id and user_id = link.user_id and deleted_at is null for update;
  if not found then
    return false;
  end if;
  perform private.count_assistant_change(link.user_id, p_delete);
  -- Keep the text an assistant replaces in the trash, so its edits can be undone too.
  if not p_delete and (coalesce(p_title, old.title) <> old.title or coalesce(p_body, old.body) <> old.body) then
    insert into public.assistant_items (user_id, kind, title, body, due_at, done, changed_by, notify_minutes, assigned_link, deleted_at)
    values (old.user_id, old.kind, left(old.title, 110) || ' (before ' || link.name || ' changed it)', old.body, old.due_at, old.done, link.name, old.notify_minutes, old.assigned_link, now());
  end if;
  update public.assistant_items
     set title = case when p_delete then title else coalesce(p_title, title) end,
         body = case when p_delete then body else coalesce(p_body, body) end,
         due_at = case when p_delete then due_at when p_clear_due then null else coalesce(p_due_at, due_at) end,
         notify_minutes = case when p_delete then notify_minutes when p_no_notify then null else coalesce(p_notify_minutes, notify_minutes) end,
         done = case when p_delete then done else coalesce(p_done, done) end,
         deleted_at = case when p_delete then now() end,
         changed_by = link.name,
         updated_at = now()
   where id = p_id;
  return true;
end;
$$;

create function public.assistant_restore(p_token text, p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  perform private.assistant_must(link.can_edit, 'edit');
  update public.assistant_items set deleted_at = null, changed_by = link.name, updated_at = now()
   where id = p_id and user_id = link.user_id and deleted_at is not null;
  return found;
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
  perform private.assistant_must(link.can_add, 'add');
  if (select count(*) from public.assistant_inbox where user_id = link.user_id) >= 200 then
    raise exception 'inbox_full' using errcode = 'PT400';
  end if;
  insert into public.assistant_inbox (user_id, sealed) values (link.user_id, p_sealed);
end;
$$;

create or replace function public.assistant_notes_write(p_token text, p_id text, p_iv text, p_data text, p_expected bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if link.wrapped_key is null
     or not exists (select 1 from public.assistant_keys k where k.user_id = link.user_id and k.share_notes) then
    raise exception 'not_shared' using errcode = 'PT403';
  end if;
  if p_expected is null then
    perform private.assistant_must(link.can_add, 'add');
    if (select count(*) from public.assistant_notes where user_id = link.user_id) >= 5000 then
      raise exception 'list_full' using errcode = 'PT400';
    end if;
    insert into public.assistant_notes (user_id, id, iv, data, edited_at, changed_by)
    values (link.user_id, p_id, p_iv, p_data, now_ms, link.name)
    on conflict do nothing;
    return found;
  end if;
  if p_data is null then
    perform private.assistant_must(link.can_delete, 'delete');
  else
    perform private.assistant_must(link.can_edit, 'edit');
  end if;
  update public.assistant_notes
     set iv = coalesce(p_iv, iv), data = coalesce(p_data, data), deleted = p_data is null,
         -- Always later than the version it replaces, even if the user's clock runs fast.
         edited_at = greatest(now_ms, p_expected + 1),
         changed_by = link.name
   where user_id = link.user_id and id = p_id and edited_at = p_expected and not deleted;
  if not found then
    return false;
  end if;
  perform private.count_assistant_change(link.user_id, p_data is null);
  return true;
end;
$$;

revoke execute on function
  public.assistant_list(text, boolean), public.assistant_add(text, text, text, text, timestamptz, integer),
  public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean, integer, boolean), public.assistant_restore(text, uuid)
from public, authenticated;
grant execute on function
  public.assistant_list(text, boolean), public.assistant_add(text, text, text, text, timestamptz, integer),
  public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean, integer, boolean), public.assistant_restore(text, uuid)
to anon;

-- 6. Notifications ----------------------------------------------------------------------------------
-- Where to send a user's notifications: one row per device that turned them on.
create table public.push_subscriptions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Only the browsers' own push services, so the sender cannot be pointed at anything else.
  endpoint text not null check (length(endpoint) < 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
create policy "Users manage own devices" on public.push_subscriptions
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete, insert (endpoint, p256dh, auth) on public.push_subscriptions to authenticated;

create or replace function private.limit_devices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_subscriptions s where s.user_id = new.user_id and s.endpoint in (
    select o.endpoint from public.push_subscriptions o where o.user_id = new.user_id order by o.created_at desc offset 20);
  return null;
end;
$$;
revoke execute on function private.limit_devices() from public, anon, authenticated;
create trigger push_subscriptions_limit after insert on public.push_subscriptions
  for each row execute function private.limit_devices();

-- The sender creates its own signing keys on its first run, so they never leave the project.
create table private.push_config (
  only_row boolean primary key default true check (only_row),
  cron_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  function_url text,
  public_key text,
  private_key jsonb
);
insert into private.push_config default values;

create or replace function public.push_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select public_key from private.push_config $$;
revoke execute on function public.push_key() from public, anon;
grant execute on function public.push_key() to authenticated;

create or replace function private.due_reminders()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select i.id from public.assistant_items i
   where i.notified_at is null and not i.done and i.deleted_at is null and i.notify_minutes is not null
     and i.due_at between now() - interval '1 day' and now() + interval '7 days'
     and i.due_at - make_interval(mins => i.notify_minutes) <= now()
     and exists (select 1 from public.push_subscriptions s where s.user_id = i.user_id)
   limit 200
$$;
revoke execute on function private.due_reminders() from public, anon, authenticated;

-- Hands each due reminder to the sender once.
create or replace function public.push_claim(p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  config private.push_config;
  due jsonb;
begin
  select * into config from private.push_config;
  if p_secret is distinct from config.cron_secret then
    raise exception 'wrong_secret' using errcode = 'PT401';
  end if;
  with claimed as (
    update public.assistant_items set notified_at = now()
     where id in (select private.due_reminders()) and notified_at is null
    returning id, user_id, title, due_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'due_at', c.due_at, 'devices', (
           select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
             from public.push_subscriptions s where s.user_id = c.user_id))), '[]'::jsonb)
    into due from claimed c;
  return jsonb_build_object('public_key', config.public_key, 'private_key', config.private_key, 'reminders', due);
end;
$$;

-- Saves the signing keys the first time only.
create or replace function public.push_set_keys(p_public text, p_private jsonb)
returns void
language sql
security definer
set search_path = ''
as $$ update private.push_config set public_key = p_public, private_key = p_private where public_key is null $$;

-- Try again next minute when a push service was down, and forget devices that are gone.
create or replace function public.push_report(p_retry uuid[], p_gone text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.push_subscriptions where endpoint = any (p_gone);
  update public.assistant_items set notified_at = null where id = any (p_retry) and due_at > now() - interval '1 hour';
end;
$$;

revoke execute on function public.push_claim(text), public.push_set_keys(text, jsonb), public.push_report(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.push_claim(text), public.push_set_keys(text, jsonb), public.push_report(uuid[], text[]) to service_role;

-- Runs daily: things in the trash for more than 30 days.
create or replace function private.clean_up()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.assistant_items where deleted_at < now() - interval '30 days';
  delete from public.vault_images where deleted_at < now() - interval '30 days';
  delete from private.vault_history where replaced_at < now() - interval '30 days';
  delete from private.assistant_usage where day < current_date - 7;
end;
$$;
revoke execute on function private.clean_up() from public, anon, authenticated;
