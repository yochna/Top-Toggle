-- =============================================================================
-- Tap & Toggle marketplace — 2/6 Jobs, money, quality, notifications.
-- Clients never write these tables directly: every change goes through the
-- SECURITY DEFINER functions in the RPC migrations.
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.booking_priority AS ENUM ('normal', 'urgent', 'emergency');
  CREATE TYPE public.booking_status AS ENUM (
    'open',               -- posted; waiting for a Pro to claim it
    'assigned',           -- a Pro claimed it (or staff assigned one)
    'on_the_way',         -- Pro travelling; live location shared
    'arrived',
    'in_progress',
    'awaiting_approval',  -- estimate sent; customer must decide
    'work_completed',     -- Pro done; customer confirms
    'closed',
    'cancelled'
  );
  CREATE TYPE public.booking_source AS ENUM ('customer', 'staff');
  CREATE TYPE public.attachment_kind AS ENUM ('issue', 'before', 'after', 'estimate', 'complaint');
  CREATE TYPE public.estimate_status AS ENUM ('pending', 'approved', 'rejected', 'superseded');
  CREATE TYPE public.estimate_item_kind AS ENUM ('labour', 'material', 'additional');
  CREATE TYPE public.payment_status AS ENUM ('pending', 'paid', 'partially_paid', 'refunded');
  CREATE TYPE public.payment_method AS ENUM ('cash', 'upi', 'bank_transfer', 'card', 'gateway', 'other');
  CREATE TYPE public.transaction_status AS ENUM ('succeeded', 'voided');
  CREATE TYPE public.complaint_status AS ENUM ('open', 'in_review', 'escalated', 'resolved', 'rejected');
  CREATE TYPE public.notification_channel AS ENUM ('in_app', 'email', 'whatsapp', 'push');
  CREATE TYPE public.delivery_status AS ENUM ('queued', 'sent', 'failed', 'skipped', 'pending_integration');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- Bookings (jobs)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.profiles(id),
  address_id uuid NOT NULL REFERENCES public.addresses(id),
  -- Snapshot so later address edits never change where a job happened.
  address jsonb NOT NULL,
  pincode text NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  lat numeric(9,6),
  lng numeric(9,6),
  source public.booking_source NOT NULL DEFAULT 'customer',
  category_id uuid NOT NULL REFERENCES public.service_categories(id),
  subcategory_id uuid REFERENCES public.service_subcategories(id),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 2000),
  priority public.booking_priority NOT NULL DEFAULT 'normal',
  status public.booking_status NOT NULL DEFAULT 'open',
  preferred_start timestamptz NOT NULL,
  preferred_end timestamptz NOT NULL,
  slot tstzrange GENERATED ALWAYS AS (tstzrange(preferred_start, preferred_end, '[)')) STORED,
  pro_id uuid REFERENCES public.pros(id),
  claimed_at timestamptz,
  assigned_by uuid,            -- staff user when assigned by hand; NULL when the Pro claimed it
  offered_pro_id uuid REFERENCES public.pros(id),
  offer_expires_at timestamptz,
  unclaimed_alerted_at timestamptz,
  pricing_type public.pricing_type NOT NULL DEFAULT 'quotation',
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
  CHECK (preferred_end > preferred_start),
  CHECK ((lat IS NULL) = (lng IS NULL)),
  CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL),
  CHECK (status <> 'closed' OR closed_at IS NOT NULL),
  CHECK (status IN ('open', 'cancelled', 'closed') OR pro_id IS NOT NULL),
  CHECK (status <> 'open' OR pro_id IS NULL),
  CHECK ((offered_pro_id IS NULL) = (offer_expires_at IS NULL)),
  -- A Pro cannot hold two live jobs whose visit windows overlap.
  CONSTRAINT ex_bookings_pro_overlap EXCLUDE USING gist (pro_id WITH =, slot WITH &&)
    WHERE (pro_id IS NOT NULL AND status IN ('assigned', 'on_the_way', 'arrived', 'in_progress', 'awaiting_approval'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON public.bookings(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_pro ON public.bookings(pro_id, preferred_start);
CREATE INDEX IF NOT EXISTS idx_bookings_open ON public.bookings(created_at) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings(status, preferred_start);
CREATE INDEX IF NOT EXISTS idx_bookings_created ON public.bookings(created_at);

-- Pros who released or were removed from a job do not see it in their pool again.
CREATE TABLE IF NOT EXISTS public.booking_pro_exclusions (
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, pro_id)
);

CREATE TABLE IF NOT EXISTS public.booking_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  from_status public.booking_status,
  to_status public.booking_status NOT NULL,
  event text NOT NULL,
  note text,
  customer_visible boolean NOT NULL DEFAULT true,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_status_history_booking ON public.booking_status_history(booking_id, created_at);
DROP TRIGGER IF EXISTS trg_booking_status_history_append_only ON public.booking_status_history;
CREATE TRIGGER trg_booking_status_history_append_only BEFORE UPDATE OR DELETE ON public.booking_status_history
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

CREATE TABLE IF NOT EXISTS public.booking_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind public.attachment_kind NOT NULL,
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 8388608),
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_attachments_booking ON public.booking_attachments(booking_id);

CREATE TABLE IF NOT EXISTS public.booking_internal_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

-- Latest position of the Pro for a job while they are on the way. One row per
-- booking; deleted as soon as the job leaves "on the way".
CREATE TABLE IF NOT EXISTS public.pro_locations (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  pro_id uuid NOT NULL REFERENCES public.pros(id) ON DELETE CASCADE,
  lat numeric(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng numeric(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m integer CHECK (accuracy_m IS NULL OR accuracy_m BETWEEN 0 AND 100000),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Estimates
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  pro_id uuid REFERENCES public.pros(id),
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
CREATE UNIQUE INDEX IF NOT EXISTS uq_booking_estimates_pending ON public.booking_estimates(booking_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.estimate_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
  estimate_id uuid NOT NULL REFERENCES public.booking_estimates(id) ON DELETE CASCADE,
  decision public.estimate_status NOT NULL CHECK (decision IN ('approved', 'rejected')),
  note text,
  decided_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Payments (recorded by hand; no online gateway yet)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  amount_payable numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_payable >= 0),
  amount_paid numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  amount_refunded numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_refunded >= 0),
  payable_overridden boolean NOT NULL DEFAULT false,
  status public.payment_status NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  CHECK (amount_paid <= amount_payable),
  CHECK (status <> 'paid' OR amount_paid = amount_payable),
  CHECK (status <> 'partially_paid' OR (amount_paid > 0 AND amount_paid < amount_payable)),
  CHECK (status <> 'refunded' OR amount_refunded > 0)
);

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  method public.payment_method NOT NULL,
  status public.transaction_status NOT NULL DEFAULT 'succeeded',
  reference text,
  gateway_signature_verified boolean NOT NULL DEFAULT false,
  paid_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  recorded_by uuid,
  recorded_by_pro boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (method <> 'gateway' OR status <> 'succeeded' OR gateway_signature_verified)
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_paid ON public.payment_transactions(paid_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_transactions_reference
  ON public.payment_transactions(method, reference) WHERE reference IS NOT NULL AND status = 'succeeded';

CREATE TABLE IF NOT EXISTS public.payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  transaction_id uuid UNIQUE REFERENCES public.payment_transactions(id) ON DELETE CASCADE,
  receipt_number text NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  reference text,
  processed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

-- ---------------------------------------------------------------------------
-- Reviews & complaints
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  pro_id uuid REFERENCES public.pros(id),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE INDEX IF NOT EXISTS idx_reviews_pro ON public.reviews(pro_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.complaints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  customer_id uuid NOT NULL REFERENCES public.profiles(id),
  pro_id uuid REFERENCES public.pros(id),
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
CREATE INDEX IF NOT EXISTS idx_complaints_customer ON public.complaints(customer_id);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON public.complaints(status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.complaint_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id uuid NOT NULL REFERENCES public.complaints(id) ON DELETE CASCADE,
  from_status public.complaint_status,
  to_status public.complaint_status NOT NULL,
  note text,
  customer_visible boolean NOT NULL DEFAULT true,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_complaint_history_append_only ON public.complaint_history;
CREATE TRIGGER trg_complaint_history_append_only BEFORE UPDATE OR DELETE ON public.complaint_history
  FOR EACH ROW EXECUTE FUNCTION public.tt_prevent_mutation();

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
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
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications(user_id) WHERE read_at IS NULL;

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

SELECT count(public.tt_add_audit_columns_triggers(t::regclass)) FROM unnest(ARRAY[
  'public.bookings', 'public.payments', 'public.complaints'
]) AS t;
