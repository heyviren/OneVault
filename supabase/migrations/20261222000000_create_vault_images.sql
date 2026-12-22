-- Encrypted pictures attached to vault items. Like the vault, the server only sees ciphertext:
-- each image's key is stored inside the encrypted vault.
create table public.vault_images (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  iv text not null check (length(iv) <= 32),
  data text not null check (octet_length(data) <= 4000000),
  size integer generated always as (octet_length(data)) stored,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.vault_images enable row level security;

create policy "Users read own images" on public.vault_images
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users add own images" on public.vault_images
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users delete own images" on public.vault_images
  for delete to authenticated using ((select auth.uid()) = user_id);

revoke all on public.vault_images from anon, authenticated;
grant select, delete on public.vault_images to authenticated;
-- created_at and user_id are always set by the server.
grant insert (id, iv, data) on public.vault_images to authenticated;

-- At most 100 MB of images per user.
create or replace function public.check_image_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select coalesce(sum(size), 0) from public.vault_images where user_id = new.user_id) + octet_length(new.data) > 100000000 then
    raise exception 'image_quota';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_image_quota() from public, anon, authenticated;

create trigger vault_images_quota before insert on public.vault_images
  for each row execute function public.check_image_quota();
