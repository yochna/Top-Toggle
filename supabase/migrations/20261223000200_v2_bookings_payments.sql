-- =============================================================================
-- Tap & Toggle v2 — 3/5 Bookings, assignments, estimates, payments, reviews,
-- complaints, notifications.
--
-- Bookings are never written directly by clients: all inserts and status
-- changes go through SECURITY DEFINER RPCs (migration 5) that validate the
-- transition and record history. RLS on these tables is SELECT-only for
-- authenticated users.
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.booking_priority AS ENUM ('normal', 'urgent', 'emergency');
  CREATE TYPE public.booking_status AS ENUM (
    'submitted',          -- resident raised it
    'received',           -- office acknowledged
    'assigned',           -- technician assigned, awaiting acceptance
    'confirmed',          -- technician accepted; appointment confirmed
    'on_the_way',
    'arrived',
    'in_progress',
    'awaiting_approval',  -- estimate submitted, resident must decide
    'work_completed',     -- technician done; awaiting resident confirmation
    'closed',
    'cancelled'
  );
  CREATE TYPE public.booking_source AS ENUM ('resident', 'helpdesk', 'admin');
  CREATE TYPE public.assignment_status AS ENUM ('pending', 'accepted', 'rejected', 'cancelled', 'completed');
  CREATE TYPE public.attachment_kind AS ENUM ('issue', 'before', 'after', 'estimate', 'review', 'complaint');
  CREATE TYPE public.estimate_status AS ENUM ('pending', 'approved', 'rejected', 'superseded');
  CREATE TYPE public.estimate_item_kind AS ENUM ('labour', 'material', 'additional');
  CREATE TYPE public.payment_status AS ENUM ('pending', 'paid', 'partially_paid', 'failed', 'refunded');
  CREATE TYPE public.payment_method AS ENUM ('cash', 'upi', 'bank_transfer', 'card', 'gateway', 'other');
  CREATE TYPE public.transaction_status AS ENUM ('succeeded', 'failed', 'voided');
  CREATE TYPE public.refund_status AS ENUM ('requested', 'processed', 'rejected');
  CREATE TYPE public.complaint_status AS ENUM ('open', 'in_review', 'escalated', 'resolved', 'rejected');
  CREATE TYPE public.notification_channel AS ENUM ('in_app', 'email', 'whatsapp', 'push');
  CREATE TYPE public.delivery_status AS ENUM ('queued', 'sent', 'failed', 'skipped', 'pending_integration');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  reference text NOT NULL UNIQUE,
  apartment_id uuid NOT NULL REFERENCES public.apartments(id),
  resident_member_id uuid NOT NULL REFERENCES public.society_members(id), -- whom the job is for
  source public.booking_source NOT NULL DEFAULT 'resident',
  category_id uuid NOT NULL REFERENCES public.service_categories(id),
  subcategory_id uuid REFERENCES public.service_subcategories(id),
  item_id uuid REFERENCES public.service_items(id),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 2000),
  priority public.booking_priority NOT NULL DEFAULT 'normal',
  status public.booking_status NOT NULL DEFAULT 'submitted',
  preferred_start timestamptz,
  preferred_end timestamptz,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  technician_id uuid REFERENCES public.technicians(id), -- current assignee (denormalised)
  pricing_type public.pricing_type NOT NULL DEFAULT 'quotation', -- snapshot at booking time
  base_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_amount >= 0),
  revisit_of uuid REFERENCES public.bookings(id),
  cancel_reason text,
  completed_at timestamptz,
  closed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (preferred_end IS NULL OR preferred_end > preferred_start),
  CHECK (scheduled_end IS NULL OR scheduled_end > scheduled_start),
  CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL),
  CHECK (status <> 'closed' OR closed_at IS NOT NULL),
  CHECK (status NOT IN ('assigned','confirmed','on_the_way','arrived','in_progress','awaiting_approval','work_completed')
         OR technician_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_bookings_society_status ON public.bookings(society_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_society_created ON public.bookings(society_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_apartment ON public.bookings(apartment_id);
CREATE INDEX IF NOT EXISTS idx_bookings_resident ON public.bookings(resident_member_id);
CREATE INDEX IF NOT EXISTS idx_bookings_technician ON public.bookings(technician_id) WHERE technician_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bookings_scheduled ON public.bookings(society_id, scheduled_start) WHERE scheduled_start IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.booking_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  technician_id uuid NOT NULL REFERENCES public.technicians(id),
  status public.assignment_status NOT NULL DEFAULT 'pending',
  slot tstzrange NOT NULL,
  instructions text,
  assigned_by uuid,
  responded_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (NOT isempty(slot)),
  CHECK (status <> 'rejected' OR length(trim(coalesce(rejection_reason, ''))) >= 3),
  -- A technician cannot hold two live assignments that overlap in time.
  CONSTRAINT ex_booking_assignments_no_overlap EXCLUDE USING gist (
    technician_id WITH =, slot WITH &&
  ) WHERE (status IN ('pending', 'accepted'))
);
CREATE INDEX IF NOT EXISTS idx_booking_assignments_booking ON public.booking_assignments(booking_id);
CREATE INDEX IF NOT EXISTS idx_booking_assignments_technician ON public.booking_assignments(technician_id, status);
CREATE INDEX IF NOT EXISTS idx_booking_assignments_society ON public.booking_assignments(society_id);
-- Only one live assignment per booking.
CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_assignments_live ON public.booking_assignments(booking_id)
  WHERE status IN ('pending', 'accepted');

CREATE TABLE IF NOT EXISTS public.booking_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  from_status public.booking_status,
  to_status public.booking_status NOT NULL,
  event text NOT NULL, -- e.g. 'status_change', 'assigned', 'estimate_submitted', 'rescheduled'
  note text,
  resident_visible boolean NOT NULL DEFAULT true,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_status_history_booking ON public.booking_status_history(booking_id, created_at);
DROP TRIGGER IF EXISTS trg_booking_status_history_append_only ON public.booking_status_history;
CREATE TRIGGER trg_booking_status_history_append_only BEFORE UPDATE OR DELETE ON public.booking_status_history
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

CREATE TABLE IF NOT EXISTS public.booking_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind public.attachment_kind NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 8388608),
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_booking_attachments_booking ON public.booking_attachments(booking_id);

CREATE TABLE IF NOT EXISTS public.booking_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE INDEX IF NOT EXISTS idx_booking_internal_notes_booking ON public.booking_internal_notes(booking_id);

CREATE TABLE IF NOT EXISTS public.booking_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  technician_id uuid REFERENCES public.technicians(id),
  version integer NOT NULL DEFAULT 1,
  labour_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (labour_amount >= 0),
  material_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (material_amount >= 0),
  additional_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (additional_amount >= 0),
  total_amount numeric(12,2) GENERATED ALWAYS AS (labour_amount + material_amount + additional_amount) STORED,
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 3 AND 2000),
  status public.estimate_status NOT NULL DEFAULT 'pending',
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  UNIQUE (booking_id, version)
);
CREATE INDEX IF NOT EXISTS idx_booking_estimates_booking ON public.booking_estimates(booking_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_estimates_pending ON public.booking_estimates(booking_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.estimate_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  estimate_id uuid NOT NULL REFERENCES public.booking_estimates(id) ON DELETE CASCADE,
  kind public.estimate_item_kind NOT NULL,
  description text NOT NULL,
  quantity numeric(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(12,2) GENERATED ALWAYS AS (round(quantity * unit_price, 2)) STORED
);
CREATE INDEX IF NOT EXISTS idx_estimate_items_estimate ON public.estimate_items(estimate_id);

CREATE TABLE IF NOT EXISTS public.estimate_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  estimate_id uuid NOT NULL REFERENCES public.booking_estimates(id) ON DELETE CASCADE,
  decision public.estimate_status NOT NULL CHECK (decision IN ('approved', 'rejected')),
  note text,
  decided_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_estimate_approvals_estimate ON public.estimate_approvals(estimate_id);

-- ---------------------------------------------------------------------------
-- Payments: one ledger row per booking, many transactions against it.
-- amount_paid is maintained from succeeded transactions minus processed refunds.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  amount_payable numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_payable >= 0),
  amount_paid numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  amount_refunded numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_refunded >= 0),
  status public.payment_status NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  -- amount_paid is net of processed refunds.
  CHECK (amount_paid <= amount_payable),
  CHECK (status <> 'paid' OR amount_paid = amount_payable),
  CHECK (status <> 'partially_paid' OR (amount_paid > 0 AND amount_paid < amount_payable)),
  CHECK (status <> 'refunded' OR amount_refunded > 0)
);
CREATE INDEX IF NOT EXISTS idx_payments_society_status ON public.payments(society_id, status);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method public.payment_method NOT NULL,
  status public.transaction_status NOT NULL DEFAULT 'succeeded',
  reference text, -- UPI ref / bank UTR / gateway payment id
  gateway text,
  gateway_order_id text,
  gateway_signature_verified boolean NOT NULL DEFAULT false,
  paid_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Online gateway transactions may only be 'succeeded' once the signature is verified.
  CHECK (method <> 'gateway' OR status <> 'succeeded' OR gateway_signature_verified)
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_payment ON public.payment_transactions(payment_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_transactions_reference
  ON public.payment_transactions(society_id, method, reference) WHERE reference IS NOT NULL AND status = 'succeeded';

CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  transaction_id uuid UNIQUE REFERENCES public.payment_transactions(id) ON DELETE CASCADE,
  receipt_number text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (society_id, receipt_number)
);

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  status public.refund_status NOT NULL DEFAULT 'requested',
  reference text,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE INDEX IF NOT EXISTS idx_refunds_payment ON public.refunds(payment_id);

-- ---------------------------------------------------------------------------
-- Customer experience
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  technician_id uuid REFERENCES public.technicians(id),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE INDEX IF NOT EXISTS idx_reviews_society ON public.reviews(society_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_technician ON public.reviews(technician_id);

CREATE TABLE IF NOT EXISTS public.complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  reference text NOT NULL UNIQUE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  raised_by_member_id uuid NOT NULL REFERENCES public.society_members(id),
  technician_id uuid REFERENCES public.technicians(id),
  category_id uuid REFERENCES public.service_categories(id),
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 160),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 2000),
  wants_revisit boolean NOT NULL DEFAULT false,
  revisit_booking_id uuid REFERENCES public.bookings(id),
  status public.complaint_status NOT NULL DEFAULT 'open',
  resolution text,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (status NOT IN ('resolved', 'rejected') OR resolution IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_complaints_society_status ON public.complaints(society_id, status);
CREATE INDEX IF NOT EXISTS idx_complaints_booking ON public.complaints(booking_id);
CREATE INDEX IF NOT EXISTS idx_complaints_technician ON public.complaints(technician_id);

CREATE TABLE IF NOT EXISTS public.complaint_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  society_id uuid NOT NULL REFERENCES public.societies(id) ON DELETE CASCADE,
  complaint_id uuid NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
  from_status public.complaint_status,
  to_status public.complaint_status NOT NULL,
  note text,
  resident_visible boolean NOT NULL DEFAULT true,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_complaint_history_complaint ON public.complaint_history(complaint_id, created_at);
DROP TRIGGER IF EXISTS trg_complaint_history_append_only ON public.complaint_history;
CREATE TRIGGER trg_complaint_history_append_only BEFORE UPDATE OR DELETE ON public.complaint_history
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  society_id uuid REFERENCES public.societies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  link text CHECK (link IS NULL OR link ~ '^/'),
  entity text,
  entity_id uuid,
  dedupe_key text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id) WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel public.notification_channel NOT NULL,
  event text NOT NULL DEFAULT '*',
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, channel, event)
);

CREATE TABLE IF NOT EXISTS public.notification_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  channel public.notification_channel NOT NULL,
  status public.delivery_status NOT NULL DEFAULT 'queued',
  provider text,
  provider_message_id text,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_notification_delivery_logs_queue ON public.notification_delivery_logs(status, next_attempt_at)
  WHERE status = 'queued';

-- Same-society guards
CREATE OR REPLACE FUNCTION public.tt_assert_same_society_ops()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ok boolean := true;
BEGIN
  IF TG_TABLE_NAME = 'bookings' THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.apartments WHERE id = NEW.apartment_id)
        AND (SELECT society_id = NEW.society_id FROM public.society_members WHERE id = NEW.resident_member_id)
        AND (SELECT society_id = NEW.society_id FROM public.service_categories WHERE id = NEW.category_id)
        AND coalesce((SELECT society_id = NEW.society_id AND category_id = NEW.category_id FROM public.service_subcategories WHERE id = NEW.subcategory_id), true)
        AND coalesce((SELECT society_id = NEW.society_id FROM public.technicians WHERE id = NEW.technician_id), true);
  ELSIF TG_TABLE_NAME IN ('booking_assignments', 'booking_attachments', 'booking_internal_notes', 'booking_estimates',
                          'booking_status_history', 'payments', 'reviews') THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.bookings WHERE id = NEW.booking_id);
  ELSIF TG_TABLE_NAME = 'complaints' THEN
    v_ok := (SELECT society_id = NEW.society_id FROM public.society_members WHERE id = NEW.raised_by_member_id)
        AND coalesce((SELECT society_id = NEW.society_id FROM public.bookings WHERE id = NEW.booking_id), true);
  END IF;
  IF NOT coalesce(v_ok, false) THEN
    RAISE EXCEPTION 'cross-society reference rejected on %', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bookings','booking_assignments','booking_attachments','booking_internal_notes',
                           'booking_estimates','booking_status_history','payments','reviews','complaints']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_same_society ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_same_society BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tt_assert_same_society_ops()', t);
  END LOOP;
END $$;

SELECT count(public.tt_add_audit_columns_triggers(t::regclass)) AS triggers_added FROM unnest(ARRAY[
  'public.bookings', 'public.booking_assignments', 'public.payments', 'public.complaints'
]) AS t;
