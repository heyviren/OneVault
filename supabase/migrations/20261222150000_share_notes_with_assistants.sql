-- Optional: let connected assistants read and edit the user's secure notes (nothing else in the vault).
--
-- Notes are copied here encrypted with a notes-only key. Each link stores that key encrypted with a
-- key derived from the link token, and the database only knows the token's hash, so what is stored
-- here cannot be read without a link.

alter table public.assistant_links add column wrapped_key jsonb check (octet_length(wrapped_key::text) < 1000);
grant select (wrapped_key), insert (wrapped_key) on public.assistant_links to authenticated;

alter table public.assistant_keys add column share_notes boolean not null default false;
grant update (share_notes) on public.assistant_keys to authenticated;

create table public.assistant_notes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (length(id) between 1 and 100),
  iv text not null check (length(iv) < 50),
  data text not null check (length(data) < 400000),
  -- Milliseconds, comparable with the note's own change time in the vault.
  edited_at bigint not null,
  -- Name of the assistant that made the last change; null when it came from the vault.
  changed_by text,
  deleted boolean not null default false,
  primary key (user_id, id)
);
alter table public.assistant_notes enable row level security;
create policy "Users manage own shared notes" on public.assistant_notes
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.assistant_notes from anon, authenticated;
grant select, delete, insert (id, iv, data, edited_at), update (iv, data, edited_at, changed_by, deleted) on public.assistant_notes to authenticated;

-- Whether notes are shared, this link's copy of the key, and the notes (or just one of them).
create or replace function public.assistant_notes_read(p_token text, p_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  if not exists (select 1 from public.assistant_keys k where k.user_id = link.user_id and k.share_notes) then
    return jsonb_build_object('shared', false);
  end if;
  return jsonb_build_object('shared', true, 'key', link.wrapped_key, 'notes', coalesce((
    select jsonb_agg(jsonb_build_object('id', n.id, 'iv', n.iv, 'data', n.data, 'edited_at', n.edited_at) order by n.edited_at desc)
      from public.assistant_notes n
     where n.user_id = link.user_id and not n.deleted and (p_id is null or n.id = p_id)
  ), '[]'::jsonb));
end;
$$;

-- p_expected is the edited_at the change is based on; null adds a new note. Null data deletes.
-- Returns false if the note changed or went away in the meantime.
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
    if (select count(*) from public.assistant_notes where user_id = link.user_id) >= 5000 then
      raise exception 'list_full' using errcode = 'PT400';
    end if;
    insert into public.assistant_notes (user_id, id, iv, data, edited_at, changed_by)
    values (link.user_id, p_id, p_iv, p_data, now_ms, link.name)
    on conflict do nothing;
    return found;
  end if;
  update public.assistant_notes
     set iv = coalesce(p_iv, iv), data = coalesce(p_data, data), deleted = p_data is null,
         -- Always later than the version it replaces, even if the user's clock runs fast.
         edited_at = greatest(now_ms, p_expected + 1),
         changed_by = link.name
   where user_id = link.user_id and id = p_id and edited_at = p_expected and not deleted;
  return found;
end;
$$;

revoke execute on function public.assistant_notes_read(text, text), public.assistant_notes_write(text, text, text, text, bigint) from public, authenticated;
grant execute on function public.assistant_notes_read(text, text), public.assistant_notes_write(text, text, text, text, bigint) to anon;
