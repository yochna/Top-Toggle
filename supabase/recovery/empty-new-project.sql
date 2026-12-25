-- Step 3 of "Restoring" in docs/RELEASE-PLAN.md. Run it only on a NEW, empty
-- Supabase project, after its migrations and before loading backup-data.sql.
-- Migrations put in some starting rows (roles, services, settings) that the
-- backup also holds; this clears them so that both don't collide.
-- It stops without changing anything if the project has any user or booking.
DO $$
DECLARE v_tables text;
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM public.bookings) THEN
    RAISE EXCEPTION 'Stopped: this project has users or bookings. Use a new, empty project.';
  END IF;
  SELECT string_agg(format('public.%I', relname), ', ') INTO v_tables FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r';
  EXECUTE 'TRUNCATE ' || v_tables;
  PERFORM set_config('storage.allow_delete_query', 'true', true);
  DELETE FROM storage.buckets;
END $$;
