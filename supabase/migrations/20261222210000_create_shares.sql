-- Share links: an item encrypted on the user's device, which anyone with the link can open a limited
-- number of times. The key is only in the link, after the "#", so it never reaches the server.
create table public.shares (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  iv text not null check (length(iv) < 50),
  data text not null check (length(data) < 200000),
  views integer not null default 0,
  max_views integer check (max_views between 1 and 100), -- null: no limit
  created_at timestamptz not null default now(),
  expires_at timestamptz not null check (expires_at <= created_at + interval '31 days')
);
create index shares_user on public.shares (user_id);
create index shares_expiry on public.shares (expires_at);

alter table public.shares enable row level security;
create policy "Users manage own shares" on public.shares
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.shares from anon, authenticated;
grant select (id, views, max_views, created_at, expires_at), insert (id, iv, data, max_views, expires_at), delete on public.shares to authenticated;

create or replace function private.limit_shares()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shares where user_id = new.user_id) >= 50 then
    raise exception 'too_many_shares' using errcode = 'PT400';
  end if;
  return new;
end;
$$;
revoke execute on function private.limit_shares() from public, anon, authenticated;
create trigger shares_limit before insert on public.shares
  for each row execute function private.limit_shares();

-- Opening a link counts as a view. The last allowed view removes it.
create or replace function public.open_share(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_share public.shares;
begin
  select * into found_share from public.shares where id = p_id and expires_at > now() for update;
  if not found then
    return null;
  end if;
  if found_share.views + 1 >= found_share.max_views then
    delete from public.shares where id = p_id;
  else
    update public.shares set views = views + 1 where id = p_id;
  end if;
  return jsonb_build_object('iv', found_share.iv, 'data', found_share.data);
end;
$$;
revoke execute on function public.open_share(text) from public, authenticated;
grant execute on function public.open_share(text) to anon;

-- The daily clean-up now also removes expired links.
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
  delete from public.shares where expires_at < now();
end;
$$;
