-- Checks for due reminders every minute and wakes the send-reminders function when there are any.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.send_due_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  config private.push_config;
begin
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
revoke execute on function private.send_due_reminders() from public, anon, authenticated;

select cron.schedule('onevault-reminders', '* * * * *', 'select private.send_due_reminders()');
select cron.schedule('onevault-clean-up', '17 3 * * *', $$select private.clean_up(); delete from cron.job_run_details where end_time < now() - interval '3 days'$$);
