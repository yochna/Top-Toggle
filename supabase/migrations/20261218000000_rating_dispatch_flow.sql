-- ==============================================================================
-- Tap & Toggle — Rating-based dispatch, in-app messages, completion PIN and
-- non-refundable ₹50 platform fee split (₹30 technician / ₹20 platform).
-- Run this in the Supabase SQL Editor after the earlier migrations.
-- ==============================================================================

-- Technicians can pause future requests themselves; dispatch skips paused pros.
ALTER TABLE public.pro
    ADD COLUMN IF NOT EXISTS accepting_requests BOOLEAN NOT NULL DEFAULT TRUE;

-- Customer confirms the work is finished by sharing a completion PIN with the pro.
ALTER TABLE public.job
    ADD COLUMN IF NOT EXISTS completion_pin_confirmed BOOLEAN NOT NULL DEFAULT FALSE;

-- ==============================================================================
-- 1. job_offer — 5-minute, highest-rated-first offer queue
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.job_offer (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES public.job(id) ON DELETE CASCADE,
    pro_id UUID NOT NULL REFERENCES public.pro(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
    expires_at TIMESTAMPTZ NOT NULL,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Only one open offer per job at a time. This makes concurrent dispatch safe.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_job_offer_pending
    ON public.job_offer(job_id) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_job_offer_pro_status
    ON public.job_offer(pro_id, status);
CREATE INDEX IF NOT EXISTS idx_job_offer_job_status
    ON public.job_offer(job_id, status);
CREATE INDEX IF NOT EXISTS idx_job_offer_pending_expires
    ON public.job_offer(status, expires_at) WHERE status = 'pending';

-- ==============================================================================
-- 2. job_notification — in-app messages for customer and technician
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.job_notification (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES public.job(id) ON DELETE CASCADE,
    recipient_role TEXT NOT NULL CHECK (recipient_role IN ('customer', 'pro')),
    recipient_id UUID NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    href TEXT,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_job_notification_recipient
    ON public.job_notification(recipient_role, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_job_notification_job
    ON public.job_notification(job_id);

-- ==============================================================================
-- 3. platform_fee — ₹50 non-refundable booking fee ledger
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.platform_fee (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL UNIQUE REFERENCES public.job(id) ON DELETE CASCADE,
    pro_id UUID REFERENCES public.pro(id) ON DELETE SET NULL,
    amount NUMERIC(10, 2) NOT NULL DEFAULT 50.00,
    pro_amount NUMERIC(10, 2) NOT NULL DEFAULT 30.00,
    platform_amount NUMERIC(10, 2) NOT NULL DEFAULT 20.00,
    status TEXT NOT NULL DEFAULT 'recorded'
        CHECK (status IN ('recorded', 'paid', 'waived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_platform_fee_pro ON public.platform_fee(pro_id);

-- ==============================================================================
-- 4. RLS — only the service role may access these tables. The app reads/writes
-- through signed Server Actions; customer and technician identities are never
-- exposed to public/an authenticated Supabase client.
-- ==============================================================================
ALTER TABLE public.job_offer ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_fee ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_all_job_offer" ON public.job_offer
    FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_job_notification" ON public.job_notification
    FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_platform_fee" ON public.platform_fee
    FOR ALL TO service_role USING (true) WITH CHECK (true);
