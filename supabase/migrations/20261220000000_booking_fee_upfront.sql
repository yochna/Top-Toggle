-- ==============================================================================
-- Booking fee is paid UPFRONT by the customer to Tap & Toggle's UPI account as
-- soon as a technician accepts. The operator then verifies it and manually pays
-- the technician's share. This extends platform_fee into a small payment ledger.
--
--   recorded  -> technician accepted, customer has not paid yet
--   submitted -> customer says they paid and gave a UPI reference (UTR)
--   paid      -> operator confirmed the money arrived in our account
--   waived    -> operator waived the fee
-- ==============================================================================

ALTER TABLE public.platform_fee DROP CONSTRAINT IF EXISTS platform_fee_status_check;
ALTER TABLE public.platform_fee
    ADD CONSTRAINT platform_fee_status_check
    CHECK (status IN ('recorded', 'submitted', 'paid', 'waived'));

ALTER TABLE public.platform_fee
    ADD COLUMN IF NOT EXISTS upi_ref_no TEXT,
    ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pro_payout_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (pro_payout_status IN ('pending', 'paid')),
    ADD COLUMN IF NOT EXISTS pro_payout_ref TEXT,
    ADD COLUMN IF NOT EXISTS pro_payout_at TIMESTAMPTZ;

-- A UPI reference can only back one booking fee (stops re-using one payment for many jobs).
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_fee_upi_ref
    ON public.platform_fee(upi_ref_no)
    WHERE upi_ref_no IS NOT NULL;

-- Fees that were already settled under the old flow are treated as fully handled.
UPDATE public.platform_fee
   SET pro_payout_status = 'paid', pro_payout_at = COALESCE(paid_at, now())
 WHERE status = 'paid' AND pro_payout_status = 'pending';
