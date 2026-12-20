-- A technician who forgot their PIN asks dispatch for a reset. The operator sees the
-- request in Admin -> Pros and issues a temporary PIN by phone/WhatsApp.
CREATE TABLE IF NOT EXISTS public.pro_reset_request (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pro_id UUID NOT NULL REFERENCES public.pro(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    handled_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_pro_reset_request_status ON public.pro_reset_request(status, created_at DESC);

ALTER TABLE public.pro_reset_request ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "service_role_all_pro_reset_request" ON public.pro_reset_request;
CREATE POLICY "service_role_all_pro_reset_request" ON public.pro_reset_request
    FOR ALL TO service_role USING (true) WITH CHECK (true);
REVOKE ALL ON public.pro_reset_request FROM anon, authenticated;
