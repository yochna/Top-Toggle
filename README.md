# Tap & Toggle

A home-repair marketplace. Customers tell us what needs repair; independent
professionals ("Pros") near them pick it up from an open-job pool; a staff
console runs account controls, dispatch, catalogue, prices, payments,
complaints and reports.

| App | Path | For |
|---|---|---|
| Customer | `/app` | Anyone signed in who isn't staff. Mobile-first. |
| Pro | `/pro`, `/pro/join` | Self-service signup; can take jobs once staff have checked their photo ID. Mobile-first. |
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

## Opening for business

Nothing is bookable until staff set it up. In the console:

1. **Service areas** (`/admin/areas`): add each pincode you serve. Customers
   can request repairs only in these pincodes; the landing page checks them live.
2. **Services & pricing** (`/admin/services`): the default categories are
   seeded. Hide the ones you don't offer, add issues, and set prices
   (fixed, inspection/visit charge, or quote after visit). A service with no
   price is posted as "Quote after visit".
3. **Settings** (`/admin/settings`): business name and support contact,
   working days and hours, slot length and capacity, cancellation cutoffs,
   how long a job may stay unclaimed before staff are alerted, Pro travel
   radius limits, holidays.
4. **Pros** (`/admin/pros`): Pros sign up at `/pro/join` with their skills,
   base pincode or map location, travel radius and a UPI ID for payouts, then upload a
   photo ID. Staff check it here and approve the Pro; until then they can't see
   or take jobs. A new name, skill or profile photo needs another check. Staff
   can suspend an account at any time, which returns its unstarted jobs to the pool.

## Scheduled work

- **Job sweeper** (expired direct offers go back to the pool; staff are
  alerted about unclaimed jobs): runs every 5 minutes inside Supabase with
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
Razorpay, WhatsApp, phone alert and help functions. With the same variables, `npm run test:db:race`
fires concurrent claims, bookings and payments at that database.

```bash
npm run test:e2e
```

Drives the whole flow in Chromium against the running app and local Supabase:
Pro applies and is verified by staff, customer books from the rate card, Pro
claims it, arrives (code), sends an estimate and finishes, customer pays online
and is part-refunded, a false arrival is disputed, and the WhatsApp assistant
answers. `scripts/e2e/hardening.mjs` then covers sign-in links, staff roles,
address privacy, suspension, missed visits, complaints, disputes and email retry,
and `scripts/e2e/alerts-help.mjs` covers phone alerts, live alerts and the help chat.
Razorpay, Meta, the AI provider, Resend and the push service are replaced by the stand-in in
`scripts/e2e/fake-providers.cjs` (its header shows how to start the app with
it); without it those parts are skipped. Seeds its
own users and a throwaway pincode; refuses to run against a non-local Supabase.
