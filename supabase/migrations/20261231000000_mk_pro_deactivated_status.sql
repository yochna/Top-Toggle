-- A separate file on purpose: Postgres cannot use a new enum value in the same
-- transaction that adds it, and the next migrations use this one.
-- Status names shown to staff: draft = Not submitted, pending = Pending,
-- approved = Verified, rejected, suspended, deactivated.
ALTER TYPE public.pro_status ADD VALUE IF NOT EXISTS 'deactivated';
