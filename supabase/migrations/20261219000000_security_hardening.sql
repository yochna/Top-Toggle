-- ==============================================================================
-- Tap & Toggle — Security hardening
--
-- The app reads and writes ONLY through server actions using the service-role
-- key. Nothing in the browser talks to Postgres directly, so the anon and
-- authenticated roles need no table access at all.
--
-- Earlier migrations granted them broad access (e.g. anon SELECT on customer /
-- job with USING (true), authenticated ALL on pro / payment). Because the anon
-- key ships in the browser bundle, that exposed every customer's name, phone
-- and address and let any Supabase Auth user edit pro PIN hashes and payments.
-- ==============================================================================

-- 1. Drop every policy that is not service-role-only --------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT schemaname, tablename, policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND roles::text NOT LIKE '%service_role%'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I',
                       r.policyname, r.schemaname, r.tablename);
    END LOOP;
END $$;

-- 2. Make sure RLS is on for every table in public ----------------------------
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
    END LOOP;
END $$;

-- 3. Defence in depth: no table/sequence/function privileges for client roles --
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

-- 4. Durable, atomic rate limiter ---------------------------------------------
-- The previous in-memory Map was per serverless instance, so it barely limited
-- anything on Vercel. This lives in Postgres and is shared by all instances.
CREATE TABLE IF NOT EXISTS public.rate_limit_bucket (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.rate_limit_bucket ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_role_all_rate_limit_bucket" ON public.rate_limit_bucket;
CREATE POLICY "service_role_all_rate_limit_bucket" ON public.rate_limit_bucket
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.rate_limit_hit(
    p_key TEXT,
    p_limit INTEGER,
    p_window_ms INTEGER
)
RETURNS TABLE (ok BOOLEAN, remaining INTEGER, retry_after_sec INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_window INTERVAL := make_interval(secs => p_window_ms / 1000.0);
    v_row public.rate_limit_bucket;
BEGIN
    INSERT INTO public.rate_limit_bucket AS b (key, count, reset_at)
    VALUES (p_key, 1, v_now + v_window)
    ON CONFLICT (key) DO UPDATE
        SET count = CASE WHEN b.reset_at <= v_now THEN 1 ELSE b.count + 1 END,
            reset_at = CASE WHEN b.reset_at <= v_now THEN v_now + v_window ELSE b.reset_at END
    RETURNING b.* INTO v_row;

    -- Opportunistic cleanup so the table does not grow forever.
    IF random() < 0.01 THEN
        DELETE FROM public.rate_limit_bucket WHERE reset_at < v_now - INTERVAL '1 day';
    END IF;

    ok := v_row.count <= p_limit;
    remaining := GREATEST(0, p_limit - v_row.count);
    retry_after_sec := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_row.reset_at - v_now)))::INTEGER);
    RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(TEXT, INTEGER, INTEGER) TO service_role;

-- 5. One-time codes for technician PIN reset ----------------------------------
CREATE TABLE IF NOT EXISTS public.pro_pin_reset (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pro_id UUID NOT NULL REFERENCES public.pro(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_pro_pin_reset_pro ON public.pro_pin_reset(pro_id, created_at DESC);
ALTER TABLE public.pro_pin_reset ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_role_all_pro_pin_reset" ON public.pro_pin_reset;
CREATE POLICY "service_role_all_pro_pin_reset" ON public.pro_pin_reset
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 6. Payment idempotency: a Razorpay payment id can only be recorded once ------
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_razorpay_payment_id
    ON public.payment(razorpay_payment_id)
    WHERE razorpay_payment_id IS NOT NULL;

-- 7. Self-registered technicians start un-approved ----------------------------
-- (Existing rows are untouched. New self-registrations are inserted by the app
-- with active = false and gate_list_status = 'pending' until an admin vets them.)
