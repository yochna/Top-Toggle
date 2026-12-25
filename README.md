# Tap & Toggle

A home-repair marketplace. Customers tell us what needs repair, staff approve the
request and choose an independent professional ("Pro") that a housing society has
checked and approved, and the customer pays a visit charge by UPI before the Pro
sets off. A staff console runs approval, prices, payments, complaints and reports.

| App | Path | For |
|---|---|---|
| Customer | `/app` | Anyone signed in who isn't staff. Mobile-first. |
| Pro | `/pro`, `/pro/join` | Self-service signup; can be given jobs once a society has approved them. Mobile-first. |
| Society admin | `/society` | Checks and approves Pros for their own society, and nothing else. Mobile-first. |
| Staff console | `/admin` | Staff with roles: super admin, operations, support, finance. Desktop-first. |

Stack: Next.js (App Router) · TypeScript · Tailwind · Supabase (Auth, Postgres
with RLS, Storage) · React Hook Form + Zod · Leaflet maps · Recharts.

Status and the list of pending integrations: [docs/PROGRESS.md](docs/PROGRESS.md).
Going live: [docs/DEPLOY.md](docs/DEPLOY.md).

Free WhatsApp click-to-chat support is opt-in: set
`NEXT_PUBLIC_DISPATCH_WHATSAPP` to the dedicated business number and a support
button appears on public and customer pages. No personal number is used as a
fallback, and no paid WhatsApp API is required.

## Local setup

Needs Node 20.9+, Docker and the Supabase CLI (`npx supabase`).

```bash
npm install
```

```bash
npx supabase start
```

```bash
cp .env.example .env.local
```

Fill `.env.local` with the URL, anon key and service-role key printed by
`supabase start` (`npx supabase status` shows them again). Every variable is
documented in [.env.example](.env.example).

```bash
npm run dev
```

Migrations in `supabase/migrations` are applied by `supabase start`; to start
the database over, run `npx supabase db reset --local`.

## First administrator

Staff accounts can't be created from the app. Create the first super admin
with the service-role key, from a trusted machine:

```bash
npm run bootstrap:admin -- owner@your-domain.in "Owner Name"
```

If the email has no account, one is created and the owner sets a password with
**Forgot password** on the sign-in page. If it already has one, the script stops:
check that the account is really theirs, then run it again with `--existing`. An account with a Pro profile is refused: use a
separate email for staff. Further staff: they sign up, then a super admin
grants roles in **Team & roles** (`/admin/team`).

> Staff membership itself is only written by this script (the `staff_members`
> table has no insert policy), so run it once per new staff member.

## How a booking runs

1. The customer picks a service, describes the problem, adds a photo, an address and a time slot (or urgent), and sends the request. Until staff approve it, they can cancel free.
2. Staff approve or reject it. On approval the database gives it to an eligible society-approved Pro; nobody picks one by hand (see "How a Pro is selected" in docs/PROGRESS.md). With nobody eligible, nothing is confirmed and the customer is told. After an approval the customer can only ask to cancel; staff decide, and on any refund.
3. The customer pays ₹50 by UPI (₹150 if urgent, instead of the ₹50). The Pro can't set off until the payment is confirmed: by Razorpay's servers, or by staff who found the transaction number in the bank.
4. At the door the customer reads out a 4-digit arrival code, which the Pro enters.
5. Extra work needs an estimate the customer approves.
6. The Pro adds photos of the finished work. The customer gets a 6-digit completion code, and the booking completes when the Pro enters it.
7. The customer rates the visit (3 stars or fewer needs a reason). They can always book again, but the next visit can't be paid for or start until this is done.

Every step is checked in the database, not only on the screen. Bookings made
and given to a Pro before migration `20261231001200` finish under the old rules (`flow = 1`).

## Opening for business

Nothing is bookable until staff set it up. In the console:

1. **Service areas** (`/admin/areas`): add each pincode you serve. Customers
   can request repairs only in these pincodes; the landing page checks them live.
2. **Services & pricing** (`/admin/services`): the default categories are
   seeded. Hide the ones you don't offer, add issues, and set prices
   (fixed, inspection/visit charge, or quote after visit). A service with no
   price is posted as "Quote after visit".
3. **Settings** (`/admin/settings`): business name and support contact,
   the UPI ID customers pay the visit charge to, working days and hours, slot
   length, travel gap between jobs, how long a request may wait before staff
   are alerted, Pro travel radius limits, holidays.
4. **Societies** (`/admin/societies`): add each society and give it an admin by
   email (they sign up first). No society means no eligible Pros, so no bookings
   can be approved.
5. **Pros**: they sign up at `/pro/join`, upload a photo ID and apply to a
   society at `/pro/society`. The society admin opens the ID, goes through the checklist
   and approves. A society admin can also invite a Pro, who still has to pass
   every check. A new name, skill or photo needs another check. Staff can
   suspend an account and the society can take its approval back; either one frees the Pro's unstarted jobs.

## Scheduled work

- **Job sweeper** (staff are alerted about requests nobody approved and visits
  that were missed): runs every 5 minutes inside Supabase with
  pg_cron, set up by a migration. Nothing to configure.
- **Alerts and emails** go out right after the server action that raised them
  (`src/lib/push/worker.ts`). Alerts raised by the sweeper wait until anyone
  has the app open, which asks for news every 30 seconds.
- **Catch-up worker**: `GET /api/cron/notifications` (protected by
  `CRON_SECRET`) sends what is left, retries failed emails and also runs the
  sweeper. `vercel.json` runs it once a day, the most Vercel's Hobby plan
  allows. To make retries sooner, call it more often from any scheduler with
  `Authorization: Bearer $CRON_SECRET`, or move to a paid plan and tighten the
  schedule.

## Tests

```bash
npm test
```

Unit tests in `tests/unit`. `npm run typecheck` and `npm run lint` check types and
code rules.

```bash
PGHOST=/path/to/socket PGPORT=5432 PGUSER=postgres npm run test:db
```

Applies every migration to a throwaway database on any local Postgres and runs
`supabase/tests/*.test.sql`: job flow, RLS isolation, money, reviews,
complaints, reports, email queue, config audit, verification, visit charge,
Razorpay, WhatsApp, phone alerts, societies, codes, cancellation and feedback. With the same variables, `npm run test:db:race`
fires concurrent approvals, bookings of one slot, code guesses and payments at that database.

```bash
npm run test:e2e
```

Drives the whole flow in Chromium against the running app and local Supabase:
a society admin checks and approves a Pro, a customer books, staff approve, the ₹50
is paid and confirmed, arrival code, estimate, photos, completion code, rating,
online payment and part-refund, Pro payout, and the WhatsApp assistant
answers. `scripts/e2e/bookings.mjs` covers urgent bookings, rejection, cancelling
before and after approval, refunds, two customers racing for one slot, low ratings, history, profile
photo, feedback, the thank-you message and the staff date filters. `scripts/e2e/hardening.mjs` then covers sign-in links, staff roles,
address privacy, suspension, missed visits, complaints, disputes and email retry,
`scripts/e2e/alerts-help.mjs` covers phone alerts, live alerts and the help chat,
`scripts/e2e/access.mjs` tries every booking and society call as people who may not make it,
`scripts/e2e/rules.mjs` covers the business rules in `docs/PROGRESS.md`, and
`scripts/e2e/screens.mjs` opens every page of every role on a phone and a desktop.
Razorpay, Meta, the AI provider, Resend and the push service are replaced by the stand-in in
`scripts/e2e/fake-providers.cjs` (its header shows how to start the app with
it); without it those parts are skipped. Seeds its
own users and a throwaway pincode; refuses to run against a non-local Supabase.
