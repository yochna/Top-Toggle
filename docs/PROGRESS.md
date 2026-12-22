# Development progress

The society-based v2 plan was replaced by a marketplace model (customers,
Pros, staff). The old plan is kept in `docs/legacy/` for reference only.

"Verified" below means the named test exercises it against a real local
Supabase; it does not mean a feature is production-ready.

| Area | Built | Verified by |
|---|---|---|
| Schema, RLS, RBAC (staff roles + permissions) | Marketplace tables, RLS on every table, SECURITY DEFINER RPCs for job and money writes | `test:db` 10, 20 |
| Customer app `/app` | Addresses (pincode, map pin, "use my location"), tell us what needs repair with photos and a time slot, follow status, live Pro location while travelling, approve/reject estimates, receipts, rating, complaints, notifications | `test:db` 10, `test:e2e` |
| Pro app `/pro` | Sign up (skills, base, radius, service pincodes, UPI ID), photo ID and staff verification before any job, visit earnings, duty toggle, open-job pool with distance, claim/release, travel → arrive → work → complete, live location sharing, estimates, cash/UPI recording, time off | `test:db` 10, 20, 40, `test:e2e` |
| Matching | Live, on duty, has the skill, not on leave, within radius of base or serving the pincode; every matching Pro sees the job at the same time and the first to accept gets it; staff can offer a job to one Pro, and an unanswered offer goes back to the pool. Three releases in 24 hours pause claiming and alert staff | `test:db` 10, `test:db:race` |
| Visit charge | ₹50 once arrival is proven (customer's code, their confirmation, or a location match after 24 h). The ₹20/₹30 split lives in a private table and an append-only ledger; staff settle disputes | `test:db` 50, `test:e2e` |
| Online payments (Razorpay) | Server-made orders, checkout signature + API check, signed webhooks, reconciliation, refunds, bank disputes shown to staff | `test:db` 60, 90, `npm test`, `test:e2e` against a stand-in; **never run against Razorpay** |
| WhatsApp assistant | Signed webhook, account linking by one-time code, menu, optional AI with an output check, YES before any action, staff inbox | `test:db` 70, `npm test`, `test:e2e` against a stand-in; **never run against Meta or Anthropic** |
| Staff console `/admin` | Dashboard, jobs (filters, assign with suggestions, notes, cancel), Pro accounts (suspend/reinstate, payout details), customers, complaints + free revisit, payments (record, change payable, refund, void), services and pricing, service areas, settings and holidays, team roles, notifications, reports + CSV, audit log | `test:db` 20, 30, `test:e2e`; other pages checked in a browser, no automated test |
| Audit | Job and money RPCs log to `audit_logs`; config tables edited directly (settings, holidays, areas, catalogue, pricing, staff, roles) are logged by trigger with changed fields | `test:db` 30 |
| Privacy | Address and phone only for the assigned Pro while the job is active; job photos close to the Pro with the job; Pro payout IDs only for finance and approvers; staff views of jobs, customers, Pros, ID documents, chats and exports are logged | `test:db` 10, 90, `test:e2e` |
| Missed visits | Customer and staff are told when a visit time passes; the customer can reschedule or cancel free | `test:db` 90, `test:e2e` |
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
| Automated WhatsApp job updates | Not built | In-app + email | Needs approved message templates. The assistant only answers people who write first. |

The same list is shown to staff at `/admin/settings` (from `src/lib/integrations.ts`).

## Landing page claims

Each promise on `/` and what enforces it:

| Claim | Enforced by |
|---|---|
| Every Pro's photo ID is checked before they take a job | `submit_pro_application` needs a document; only `review_pro` (permission `pros.approve`, never your own account) approves; `claim_booking` and `open_jobs` need an approved Pro. Changing name or photo, or adding a trade, sends them back for a check. Losing the only verified ID ends approval. Staff are alerted when a Pro's phone or UPI ID changes. |
| Visit charge shown before booking, owed only once the Pro reaches you | `create_booking` refuses unless the caller accepted the current amount; `visit_fees` is added to the bill only when confirmed. |
| Set prices shown while booking and saved with the job | `create_booking` snapshots the active price onto the booking. Staff can still change the payable amount with a reason (audited). |
| Nothing extra without your yes | An estimate moves the job to `awaiting_approval`; the customer decides in the app, or staff record the customer's decision with a mandatory note (e.g. "Approved by phone"). The Pro can't approve it. |
| Address private until a Pro takes the job | `open_jobs` returns area, pincode and distance only; `job_contact` returns address and phone to the assigned Pro while the job is active. |
| Pay after the work, receipt in the app; online only when live keys are set | `record_payment` (Pro: cash/UPI only), `tt_gateway_capture` (service role, verified results only), `payment_receipts`. |
| Rate every visit, complain from the job page, free revisit | `submit_review`, `raise_complaint`, `create_revisit` (support role). |
| Follow the Pro on a map while they travel, if they share | `pro_locations` written only while `on_the_way`; rows deleted on any other status. |
| 4-digit arrival code confirms the visit | Customer sees the code; the Pro must enter it, or the customer confirms the arrival themselves (`src/lib/actions/visits.ts`). |
| Sample bill in "Why us" | First fixed price in the live catalogue plus the current visit charge. |
| "From ₹…" on a service card | The lowest fixed price in the live catalogue; hidden when a service has none. |
| Areas served, pincode check | `service_areas` and `check_pincode`; nothing is hard-coded. |

The person in `public/images/pro.webp` is an illustration taken from the design
reference, not a real Pro. Replace it with a real team photo when there is one
(same file name, transparent background). No customer reviews, booking counts,
app-store badges or round-the-clock support are shown, because none exist yet.

If behaviour changes, update the claim in `src/app/(marketing)/page.tsx` in
the same change.

## Known gaps

- Staff pages are only partly covered by browser tests (roles, Pro review,
  payments, jobs, WhatsApp inbox). The others were checked by hand.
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
- Location proof relies on the Pro's phone and can be faked. The customer's
  code is the strong proof; staff see which one was used.
- Confirm email is off in Supabase Auth, so email addresses are unproven. Turn it
  on (needs SMTP) before opening to the public.
