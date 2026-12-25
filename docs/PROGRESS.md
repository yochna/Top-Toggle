# Development progress

A marketplace of customers, independent Pros and staff, where housing societies
approve the Pros. The first society-based plan (`docs/legacy/`) is a different
product and is kept for reference only.

"Verified" below means the named test exercises it against a real local
Supabase; it does not mean a feature is production-ready.

| Area | Built | Verified by |
|---|---|---|
| Schema, RLS, RBAC (staff roles + permissions) | Marketplace tables, RLS on every table, SECURITY DEFINER RPCs for job and money writes | `test:db` 10, 20 |
| Customer app `/app` | Addresses with flat and building, booking with a required description and photo (speech-to-text where the browser has it), free slots only, 11-step tracker, pay the visit charge, codes, estimates, live Pro location, full history with filters, receipts, required rating, complaints, profile photo | `test:db` 10, 92, 94, `test:e2e` |
| Pro app `/pro` | Sign up (skills, base, radius, service pincodes, UPI ID), photo ID, apply to societies, jobs given by staff, set off once the visit charge is confirmed, arrival and completion codes, required photos of the finished work, live location sharing, estimates, cash/UPI recording for the work, visit earnings, time off | `test:db` 10, 20, 40, 92, `test:e2e` |
| Societies `/society` | Society admin role limited to one society: checklist, documents (every opening logged), approve, reject, suspend, take back, invite a Pro, jobs in the society, record of every decision. Nobody can approve themselves | `test:db` 92, `test:e2e` |
| Feedback and support | Form for visitors and customers with screenshot, reference number, staff inbox, status and reply | `test:db` 94, `test:e2e` |
| AI insights | Suggestions worked out by fixed rules from real bookings, shown with their period and reason; quiet below a minimum number of bookings. Optional AI summary. Never changes a price | `npm test`, `test:e2e` (page opens) |
| Matching | Eligible = approved by a society, on duty, has the skill, not on leave, covers the pincode, free at that time with travel time around other visits. Staff see who is eligible and why others are not; the database refuses an ineligible choice | `test:db` 10, 92, `test:db:race` |
| Visit charge | ₹50, or ₹150 for urgent, fixed by the database. Paid by UPI after approval and confirmed by Razorpay or staff before the Pro can set off; a screenshot is never proof. The split (₹20/₹30, urgent ₹100/₹50) lives in a private table; staff record what they send Pros under Payouts | `test:db` 50, 92, `test:e2e` |
| Online payments (Razorpay) | Server-made orders, checkout signature + API check, signed webhooks, reconciliation, refunds, bank disputes shown to staff | `test:db` 60, 90, `npm test`, `test:e2e` against a stand-in; **never run against Razorpay** |
| WhatsApp assistant | Signed webhook, account linking by one-time code, menu, optional AI with an output check, YES before any action, staff inbox | `test:db` 70, `npm test`, `test:e2e` against a stand-in; **never run against Meta or Anthropic** |
| Staff console `/admin` | Dashboard, jobs (filters, approve or reject, "find another Pro", notes, cancel), Pro accounts (suspend/reinstate, payout details), customers, complaints + free revisit, payments (record, change payable, refund, void), services and pricing, service areas, settings and holidays, team roles, notifications, reports + CSV, audit log | `test:db` 20, 30, `test:e2e`; other pages checked in a browser, no automated test |
| Audit | Job and money RPCs log to `audit_logs`; config tables edited directly (settings, holidays, areas, catalogue, pricing, staff, roles) are logged by trigger with changed fields | `test:db` 30 |
| Privacy | Address and phone only for the assigned Pro while the job is active; job photos close to the Pro with the job; Pro payout IDs only for finance and approvers; staff views of jobs, customers, Pros, ID documents, chats and exports are logged | `test:db` 10, 90, `test:e2e` |
| Missed visits | Customer and staff are told when a visit time passes; the customer can pick a new time | `test:db` 90, `test:e2e` |
| Email | Queue + worker, five tries, per-user opt-out; sending needs Resend keys | `test:db` 20, 90, `npm test`, `test:e2e` against a stand-in; **never run against Resend** |
| Landing page | Rate card opens the booking form filled in, live pincode check, catalogue from the database, claims matched to behaviour (see below) | Manual |
| PWA | Web manifest only (installable). No service worker, no offline mode. | — |

## Pending integrations

| Integration | State | What works without it | To enable |
|---|---|---|---|
| Email (Resend) | Code complete, **pending keys** | Emails are queued and marked `pending_integration`; never reported as sent. In-app notifications work. | `RESEND_API_KEY`, `NOTIFICATIONS_FROM_EMAIL` (verified domain), `CRON_SECRET`. |
| Phone alerts (web push) | Built; tested against a stand-in push service, **not yet on a real phone** | Alerts in the app, live every 30 s while it is open | Apply migration `20261231001000`, then each person taps Turn on. No keys: the site makes its own pair in `push_keys`. iPhones need the site added to the Home Screen first. |
| Help chat on the website | Built. Free built-in answers, live job status for the signed-in customer, and messages to staff. **AI answers pending a key** | Everything except free-form AI answers | Free: `GEMINI_API_KEY` (cleaned questions only, never job data; tested against a stand-in, **not yet with a real key**). Paid: `ANTHROPIC_API_KEY`, `WHATSAPP_AI_MODEL` (shared with WhatsApp). Capped at 40 AI replies a day per customer, 10 per visitor and 2,000 in all. |
| Scheduling | Sweeper: pg_cron every 5 min (migration). Alerts and emails go out right after the action that raised them; a daily Vercel cron catches the rest. | — | A failed email is retried by the next action or the daily run. For sooner, call `/api/cron/notifications` from an external scheduler. |
| Phone OTP (SMS) | Pending provider | Email sign-in | SMS provider in Supabase → Authentication → Phone. |
| Map tiles | Works with any XYZ tile URL | Without `NEXT_PUBLIC_MAP_TILE_URL` maps are hidden; pincode + "use my location" still work | Use a tile provider for production (OSM's public server forbids heavy use). |
| Reverse geocoding | Not built | Customer types the address and drops a pin | — |
| Online payments (Razorpay) | Code complete, **pending keys and a real test-mode run** | Cash/UPI recorded by the Pro or staff, numbered receipts | `RAZORPAY_*`; see DEPLOY step 6. `record_payment` still refuses `gateway`: only verified gateway results can create those entries. |
| WhatsApp support chat (click-to-chat) | Built, inside the help chat and on job pages | Hidden until `NEXT_PUBLIC_DISPATCH_WHATSAPP` is set; in-app + email still work | Set the dedicated business number. No paid API needed. |
| WhatsApp assistant | Code complete, **pending Meta setup and a real run** | Click-to-chat, in-app + email | `WHATSAPP_*`; AI replies also need `ANTHROPIC_API_KEY`, `WHATSAPP_AI_MODEL`. See DEPLOY step 7. |
| WhatsApp thank-you after a completed visit | Code complete, **pending an approved template and a real run**. Queued once per booking, only for customers who connected WhatsApp; marked sent or delivered only when Meta says so | Nothing is sent; staff see it as not set up | `WHATSAPP_*`, `WHATSAPP_TEMPLATE_SERVICE_THANKS`. See DEPLOY step 7. |
| Other WhatsApp job updates | Not built | In-app + email | Needs more approved templates. |
| Speech-to-text | Uses the browser's own (Chrome, Safari). The browser may send speech to its maker; we never get the audio | The button is hidden and people type | — |

The same list is shown to staff at `/admin/settings` (from `src/lib/integrations.ts`).

## Landing page claims

Each promise on `/` and what enforces it:

| Claim | Enforced by |
|---|---|
| Society-approved Pros: linked to a participating society and approved before any job | `tt_eligible_pros` and `assign_booking` need an active approval by a society (`tt_pro_cleared`); every required item in `verification_items` must pass and the photo ID must be opened and accepted first. An admin can't approve themselves. |
| The list of checks | Read from `verification_items`. Done by the society's own admin; the page says they are not police or government checks. |
| Visit charge shown before booking, paid by UPI after approval | `create_booking` refuses unless the caller accepted the current amount; `transition_booking` refuses `on_the_way` until it is paid or waived. |
| Set prices shown while booking and saved with the job | `create_booking` snapshots the active price onto the booking. Staff can still change the payable amount with a reason (audited). |
| Nothing extra without your yes | An estimate moves the job to `awaiting_approval`; the customer decides in the app, or staff record the customer's decision with a mandatory note. The Pro can't approve it. |
| Address private to our team and the assigned Pro | `job_contact` returns address and phone to the assigned Pro while the job is active. |
| Cancel free until we approve | `transition_booking` lets a customer cancel only while `open`; later it is `request_cancellation`, decided by staff. |
| Pay after the work, receipt in the app; online only when live keys are set | `record_payment` (Pro: cash/UPI only), `tt_gateway_capture` (service role, verified results only), `payment_receipts`. |
| Rate every visit, complain from the job page, free revisit | `submit_review`, `raise_complaint`, `create_revisit` (support role). |
| Follow the Pro on a map while they travel, if they share | `pro_locations` written only while `on_the_way`; rows deleted on any other status. |
| A code at the door and a code when the work is done; the Pro can't see either | Codes are readable only by the customer; five wrong tries lock entry for 15 minutes; every try is logged. |
| Reply aim of 48 to 72 hours | A promise by the team, not enforced. Staff see waiting messages on the dashboard. |
| Sample bill in "Why us" | First fixed price in the live catalogue plus the current visit charge. |
| "From ₹…" on a service card | The lowest fixed price in the live catalogue; hidden when a service has none. |
| Areas served, pincode check | `service_areas` and `check_pincode`; nothing is hard-coded. |

The person in `public/images/pro.webp` is an illustration taken from the design
reference, not a real Pro. Replace it with a real team photo when there is one
(same file name, transparent background). No customer reviews, booking counts,
app-store badges or round-the-clock support are shown, because none exist yet.

If behaviour changes, update the claim in `src/app/(marketing)/page.tsx` in
the same change.

## How a Pro is selected

Migration `20261231001400_mk_auto_assign.sql`. Tested in `supabase/tests/96_auto_assign.test.sql`, `scripts/db-race-test.mjs` and `scripts/e2e/marketplace.mjs`.

**Who may approve:** staff with `bookings.assign`. Nobody, the owner included, can name a Pro: `assign_booking` can no longer be called by a signed-in user.

**Who is eligible** (`tt_eligible_pros`). The Pro must:

1. have an approved account and be on duty;
2. do this service;
3. serve this address;
4. be approved by the booking's society, with every required check passed and the photo ID accepted. If the address has no listed society, an approval by any participating society counts;
5. be free at that time, with travel time and leave counted. For urgent: free now;
6. not be the customer, and not have had this job taken away before.

**Who gets it:** the first of these after sorting by fewest jobs in hand, nearest, best rated, longest since their last job. Same order as the old "Best match" list.

**What happens**

| Step | Result |
|---|---|
| Customer sends a request | Goes to the approval list. If nobody is eligible, the job page says so and the team's alert says so |
| Staff approve (`approve_booking`) | Each candidate is locked and checked again. If one has just become busy, the next is tried |
| A Pro was found | Booking is Approved. Customer and Pro are told. Only now does the customer see the Pro |
| Nobody was found | Booking stays a request. Nothing is confirmed or charged. The customer is told and can wait, change the time or cancel free |
| Somebody becomes free later | The team is alerted once. They still have to approve: nothing is approved by itself |
| The Pro can't come, before setting off (`change_booking_pro`) | The next eligible Pro gets it. With nobody free, nothing changes |
| The job is taken back later, given up, or moved to a new time | Back to the approval list |

**Closed society:** staff can allow a Pro of another society, with a reason. The customer is told and can cancel free. This is the only exception to rule 4.

## Business rules agreed before launch

Tested in `supabase/tests/94_business_rules.test.sql` and `scripts/e2e/rules.mjs`.

1. **Taking a job back after the Pro came.** The first Pro keeps their share, and the reason is in the timeline and
   the audit log. The customer never pays twice. A second Pro who also comes gets no automatic share: it waits
   under Payouts to Pros, where finance pays or declines it. If paid, it comes out of the platform's part.
2. **A society that closes.** Its bookings stay as the customer made them. Visits not started come back to staff,
   the customer is told, and no Pro can be given one until staff with the right to assign allow a Pro from another
   society, with a reason. That Pro must be approved by an open society and serve the customer's area. Work already
   under way goes on, and staff are told.
3. **A new or repeated check** stops new jobs. Visits already given go on, unless the check is marked "about safety or
   identity" or has failed. A new safety check holds the visit until it passes. When a society fails a Pro on a check,
   or reopens a safety check, their waiting visits go back to staff. Suspending works at once, even during a job:
   the job is taken back. All of it is logged.
4. **A new phone number** can't be saved during a job. The Pro can ask for an exception; staff who approve Pros
   accept it only with a note on how they checked the person. Either way the society must check the new number
   before new jobs. There is no SMS provider, so this check is a phone call, not a code.
5. **Staff on their own booking** are customers. The database refuses them every decision on it: approve, reject,
   assign, take back, payments, refunds, waiving, codes, estimates, ratings, complaints and free revisits.
6. **Alerts to staff:** Pro late, work over its time, money waiting too long, and bookings in a state that should
   never happen. Limits are in Admin → Settings. Each problem is reported once.
7. **Rating** never blocks a request, urgent or not. It is needed before the customer pays for the next visit and
   before a Pro sets off. A free revisit doesn't wait for it. Three stars or fewer needs an explanation.

## Known gaps


- Every staff page is opened by a browser test, which checks that it loads, fits
  and names its controls. Not every button on them is pressed by one.
- Pro-side job timeline reuses customer-facing event wording.
- Email links work only in the browser that asked for them (the code flow).
  Someone who opens a confirmation on another device signs in with their
  password instead; a password reset has to be opened where it was requested.
- The content security policy allows inline scripts, because the public pages are
  cached and can't carry a per-request nonce.
- A lost Razorpay dispute is shown to staff but not booked. Record the refund on
  the job by hand.
- Rate limits are per account and per IP address; there is no CAPTCHA until it is
  switched on in Supabase Auth.
- Staff can confirm an arrival or close a job without the code when a customer's
  phone is dead. It needs a reason and is logged.
- A visit whose charge staff waive earns the Pro nothing.
- Refunds of UPI payments made outside Razorpay are sent by hand and then recorded.
- Confirm email is off in Supabase Auth, so email addresses are unproven. Turn it
  on (needs SMTP) before opening to the public.
