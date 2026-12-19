-- Customer reviews of a technician, one per job. Written only by server actions
-- (service role); clients have no table access.
CREATE TABLE IF NOT EXISTS public.job_review (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL UNIQUE REFERENCES public.job(id) ON DELETE CASCADE,
    pro_id UUID REFERENCES public.pro(id) ON DELETE SET NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    tags TEXT[] NOT NULL DEFAULT '{}',
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);
CREATE INDEX IF NOT EXISTS idx_job_review_pro ON public.job_review(pro_id, created_at DESC);

ALTER TABLE public.job_review ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_role_all_job_review" ON public.job_review;
CREATE POLICY "service_role_all_job_review" ON public.job_review
    FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.job_review FROM anon, authenticated;

-- Running totals on the technician, used for display and for dispatch ordering (health_score).
ALTER TABLE public.pro
    ADD COLUMN IF NOT EXISTS review_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS review_avg NUMERIC(3,2);
