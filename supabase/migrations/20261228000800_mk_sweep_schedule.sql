-- Run the job sweeper (expired direct offers back to the pool, unclaimed-job
-- alerts to staff) every 5 minutes inside the database with pg_cron, so it
-- works on any hosting plan. The HTTP cron route still runs it too (daily on
-- Vercel Hobby) together with the email worker; running it twice is harmless
-- because each job is flagged once.
-- Skipped where pg_cron isn't available (plain Postgres test runs).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron';
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'tt-sweep-jobs') THEN
      PERFORM cron.unschedule('tt-sweep-jobs');
    END IF;
    PERFORM cron.schedule('tt-sweep-jobs', '*/5 * * * *', 'SELECT public.tt_sweep_jobs()');
  END IF;
END $$;
