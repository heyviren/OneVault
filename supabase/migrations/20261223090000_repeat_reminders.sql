-- Reminders that repeat every day, week, month or year.
--
-- A repeating reminder is one row that moves to its next date: when it is ticked off, or by itself once
-- the next date (or the notification for it) comes round. So it is never "done", and never piles up.
alter table public.assistant_items
  add column repeat text check (repeat in ('day', 'week', 'month', 'year')),
  -- Where the user is, so 9:00 stays 9:00 when the clocks change.
  add column time_zone text check (length(time_zone) <= 64),
  -- The day of the month it started on, so the 31st returns to the 31st after a short month.
  add column repeat_day integer,
  -- When to move on to the next date by itself.
  add column next_at timestamptz;
create index assistant_items_next on public.assistant_items (next_at) where next_at is not null and not done and deleted_at is null;
grant insert (repeat, time_zone), update (repeat, time_zone) on public.assistant_items to authenticated;

-- The first date of the series that is later than p_after, and later than p_due itself.
create or replace function private.next_due(p_due timestamptz, p_repeat text, p_zone text, p_day integer, p_after timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  start timestamp := p_due at time zone p_zone;
  until timestamp := greatest(p_after, p_due) at time zone p_zone;
  first_of_month timestamp := date_trunc('month', start);
  step integer := case p_repeat when 'week' then 7 when 'year' then 12 else 1 end;
  n integer;
  month timestamp;
  result timestamptz;
begin
  if p_repeat in ('day', 'week') then
    n := (until::date - start::date) / step;
  else
    n := ((extract(year from until) - extract(year from start)) * 12 + extract(month from until) - extract(month from start))::integer / step;
  end if;
  n := greatest(n, 1);
  loop
    if p_repeat in ('day', 'week') then
      result := (start + make_interval(days => n * step)) at time zone p_zone;
    else
      month := first_of_month + make_interval(months => n * step);
      result := (month + make_interval(days => least(p_day, extract(day from month + interval '1 month' - interval '1 day')::integer) - 1) + start::time) at time zone p_zone;
    end if;
    exit when result > greatest(p_after, p_due);
    n := n + 1;
  end loop;
  return result;
end;
$$;
revoke execute on function private.next_due(timestamptz, text, text, integer, timestamptz) from public, anon, authenticated;

create or replace function private.repeat_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.due_at is null or new.kind <> 'reminder' then
    new.repeat := null;
  end if;
  if new.repeat is null then
    new.time_zone := null;
    new.repeat_day := null;
    new.next_at := null;
    return new;
  end if;
  if new.due_at not between '2000-01-01' and '2200-01-01' then
    raise exception 'bad_date' using errcode = 'PT400';
  end if;
  begin
    new.time_zone := coalesce(new.time_zone, 'UTC');
    perform now() at time zone new.time_zone;
  exception when others then
    new.time_zone := 'UTC';
  end;
  if tg_op = 'INSERT' or new.repeat_day is null or new.due_at is distinct from old.due_at or new.time_zone is distinct from old.time_zone then
    new.repeat_day := extract(day from new.due_at at time zone new.time_zone);
  end if;
  if new.done then
    new.due_at := private.next_due(new.due_at, new.repeat, new.time_zone, new.repeat_day, now());
    new.done := false;
  end if;
  new.next_at := greatest(new.due_at, private.next_due(new.due_at, new.repeat, new.time_zone, new.repeat_day, new.due_at) - make_interval(mins => coalesce(new.notify_minutes, 0)));
  return new;
end;
$$;
revoke execute on function private.repeat_item() from public, anon, authenticated;
-- The names matter: triggers run in alphabetical order, and this one has to come before the two that reset the notification.
create trigger assistant_items_a_repeat before insert on public.assistant_items
  for each row when (new.repeat is not null) execute function private.repeat_item();
create trigger assistant_items_a_repeat_change before update on public.assistant_items
  for each row when (new.repeat is not null or old.repeat is not null) execute function private.repeat_item();

-- Moves reminders whose next date has come round and lets them notify again.
create or replace function private.roll_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  item public.assistant_items;
  target timestamptz;
  following timestamptz;
begin
  for item in
    select * from public.assistant_items
     where next_at <= now() and not done and deleted_at is null
     order by next_at limit 500 for update skip locked
  loop
    begin
      target := item.due_at;
      loop
        following := private.next_due(target, item.repeat, item.time_zone, item.repeat_day, target);
        exit when greatest(target, following - make_interval(mins => coalesce(item.notify_minutes, 0))) > now();
        target := following;
      end loop;
      update public.assistant_items set due_at = target where id = item.id;
      -- Separate, because changing the date marks dates in the past as already notified.
      update public.assistant_items set repeat_day = item.repeat_day, notified_at = null where id = item.id;
    exception when others then
      -- One bad reminder must not hold up everyone else's.
      raise warning 'reminder % could not be moved: %', item.id, sqlerrm;
    end;
  end loop;
end;
$$;
revoke execute on function private.roll_reminders() from public, anon, authenticated;

create or replace function private.send_due_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  config private.push_config;
begin
  perform private.roll_reminders();
  select * into config from private.push_config;
  if config.function_url is null or not exists (select 1 from private.due_reminders()) then
    return;
  end if;
  perform net.http_post(
    url := config.function_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', config.cron_secret),
    body := '{}'::jsonb
  );
end;
$$;

-- Assistants can see and set repeats. Calls without the new values still work.
drop function public.assistant_list(text, boolean);
create function public.assistant_list(p_token text, p_trash boolean default false)
returns table (id uuid, kind text, title text, body text, due_at timestamptz, done boolean, updated_at timestamptz, notify_minutes integer, assigned_to_you boolean, repeat text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.assistant_links := private.assistant_link(p_token);
begin
  return query
    select i.id, i.kind, i.title, i.body, i.due_at, i.done, i.updated_at, i.notify_minutes, i.assigned_link is not distinct from link.id, i.repeat
      from public.assistant_items i
     where i.user_id = link.user_id and (i.deleted_at is not null) = p_trash
     order by i.done, i.due_at nulls last, i.updated_at desc
     limit 1000;
end;
$$;

drop function public.assistant_add(text, text, text, text, timestamptz, integer);
create function public.assistant_add(p_token text, p_kind text, p_title text, p_body text, p_due_at timestamptz, p_notify_minutes integer default 0, p_repeat text default null, p_time_zone text default null)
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
  insert into public.assistant_items (user_id, kind, title, body, due_at, changed_by, notify_minutes, assigned_link, repeat, time_zone)
  values (link.user_id, p_kind, p_title, coalesce(p_body, ''), p_due_at, link.name, p_notify_minutes, case when p_kind = 'reminder' then link.id end, p_repeat, p_time_zone)
  returning id into new_id;
  return new_id;
end;
$$;

-- Null leaves a value as it is; the repeat 'none' removes it. Returns false when there is no such item.
drop function public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean, integer, boolean);
create function public.assistant_update(
  p_token text, p_id uuid, p_title text default null, p_body text default null,
  p_due_at timestamptz default null, p_clear_due boolean default false, p_done boolean default null, p_delete boolean default false,
  p_notify_minutes integer default null, p_no_notify boolean default false, p_repeat text default null, p_time_zone text default null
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
    insert into public.assistant_items (user_id, kind, title, body, due_at, done, changed_by, notify_minutes, assigned_link, repeat, time_zone, deleted_at)
    values (old.user_id, old.kind, left(old.title, 110) || ' (before ' || link.name || ' changed it)', old.body, old.due_at, old.done, link.name, old.notify_minutes, old.assigned_link, old.repeat, old.time_zone, now());
  end if;
  if p_delete then
    update public.assistant_items set deleted_at = now(), changed_by = link.name, updated_at = now() where id = p_id;
    return true;
  end if;
  update public.assistant_items
     set title = coalesce(p_title, title),
         body = coalesce(p_body, body),
         due_at = case when p_clear_due then null else coalesce(p_due_at, due_at) end,
         notify_minutes = case when p_no_notify then null else coalesce(p_notify_minutes, notify_minutes) end,
         repeat = case when p_repeat = 'none' then null else coalesce(p_repeat, repeat) end,
         time_zone = coalesce(p_time_zone, time_zone),
         done = coalesce(p_done, done),
         changed_by = link.name,
         updated_at = now()
   where id = p_id;
  return true;
end;
$$;

revoke execute on function
  public.assistant_list(text, boolean), public.assistant_add(text, text, text, text, timestamptz, integer, text, text),
  public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean, integer, boolean, text, text)
from public, authenticated;
grant execute on function
  public.assistant_list(text, boolean), public.assistant_add(text, text, text, text, timestamptz, integer, text, text),
  public.assistant_update(text, uuid, text, text, timestamptz, boolean, boolean, boolean, integer, boolean, text, text)
to anon;
