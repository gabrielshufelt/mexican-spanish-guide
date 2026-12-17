-- Apapachos: runs the reminder function once an hour.
-- Replace YOUR_PROJECT_REF with your project's ref (the part before .supabase.co in your Project URL), then Run.
select cron.schedule(
  'apapachos-reminder',
  '0 * * * *',
  $$ select net.http_post(
       url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/daily-reminder',
       headers := '{"Content-Type":"application/json"}'::jsonb,
       body := '{}'::jsonb
     ); $$
);
