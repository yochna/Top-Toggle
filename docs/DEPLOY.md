# Deploy checklist

Production = one Supabase project + one Vercel project. Work top to bottom;
each step says how to check it.

Checked already: `npm run build` succeeds (all 50 routes), and the
service-role key, `CRON_SECRET` and `RESEND_API_KEY` do not appear in the
browser bundle (`.next/static`).

## 1. Supabase database

The live project already has the v1 tables. The marketplace migrations
(`20261228*_mk_*`) create new, plural-named tables next to them and don't
modify or drop v1 tables.

- [ ] Take a backup: Dashboard → Database → Backups (or `pg_dump`).
- [ ] Link the CLI and compare history:

  ```bash
  npx supabase link --project-ref YOUR_PROJECT_REF
  ```

  ```bash
  npx supabase migration list
  ```

  Every v1 migration should show as applied remotely. If one shows as local
  only, but its tables already exist, stop: `db push` would re-run it. Mark it
  applied with `npx supabase migration repair --status applied <version>`
  only after confirming its contents are already live.
- [ ] Preview, then apply:

  ```bash
  npx supabase db push --dry-run
  ```

  ```bash
  npx supabase db push
  ```

- [ ] Check: Dashboard → Storage shows `pro-documents` (private) and
  `pro-photos` (public). Dashboard → Advisors → Security shows no table
  without RLS among the new tables.

## 2. Supabase Auth

- [ ] Authentication → URL Configuration:
  - Site URL: `https://your-domain.in`
  - Redirect URLs: `https://your-domain.in/**` (add a preview pattern only if
    you want sign-in on Vercel previews).
- [ ] Authentication → Providers → Email → **Confirm email**: currently off
  on the live project (owner's choice), so sign-up logs people in at once
  without proving they own the address. Turning it on adds that check and
  needs SMTP (below); the app handles both settings.
- [ ] Authentication → SMTP: set a custom SMTP sender. Supabase's built-in
  sender is rate-limited heavily and meant for testing; sign-up and
  password-reset emails will stall without it.
- [ ] Phone sign-in (optional): configure an SMS provider under Providers →
  Phone. Until then, the login page's Phone tab replies "Phone sign-in isn't
  switched on yet. Please use email for now."


## 3. Vercel project

- [ ] Import the repo; framework preset Next.js; default build command.
- [ ] Environment variables (Production). `NEXT_PUBLIC_*` values are baked in
  at build time, so redeploy after changing them.

  | Variable | Required | Value |
  |---|---|---|
  | `NEXT_PUBLIC_SUPABASE_URL` | yes | Project URL |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | anon key |
  | `SUPABASE_SERVICE_ROLE_KEY` | yes | service-role key. Never with a `NEXT_PUBLIC_` prefix. |
  | `NEXT_PUBLIC_APP_URL` | yes | `https://your-domain.in`, used in auth email links |
  | `NEXT_PUBLIC_DISPATCH_WHATSAPP` | optional | dedicated business number (10 digits or `91…`) for the free click-to-chat support button. Leave empty to hide it; no personal number fallback. |
  | `CRON_SECRET` | yes | `openssl rand -hex 32` |
  | `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` | yes for launch | shown on `/privacy` |
  | `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION` | recommended | a production tile provider (the public OSM server forbids heavy use). Unset = maps hidden. |
  | `NEXT_PUBLIC_MAP_DEFAULT_CENTER` | optional | `lat,lng,zoom` of your city |
  | `RESEND_API_KEY`, `NOTIFICATIONS_FROM_EMAIL` | optional | job emails; without them only in-app notifications go out |

- [ ] Scheduling. The job sweeper runs every 5 minutes in Supabase via
  pg_cron (migration `20261228000800`); check it under Integrations → Cron.
  `vercel.json` calls `/api/cron/notifications` once a day (Hobby allows no
  more; a more frequent schedule makes Vercel reject the deploy). That route
  sends queued emails. Once email keys are set, call it more often from an
  external scheduler:

  ```bash
  curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://your-domain.in/api/cron/notifications
  ```

- [ ] Domain: add it under Settings → Domains; it must match `NEXT_PUBLIC_APP_URL`
  and the Supabase Site URL.

## 4. First admin and business setup

- [ ] From a trusted machine, with production values in a file that is not
  committed (for example `.env.production.local`, already gitignored):

  ```bash
  node --env-file=.env.production.local scripts/bootstrap-admin.mjs owner@your-domain.in "Owner Name"
  ```

- [ ] Sign in at `/admin`. Then, in order: Service areas → Services & pricing
  → Settings (business name and support contact appear on receipts) →
  holidays.
- [ ] Give other staff roles at `/admin/team` (they sign up first, then run
  the bootstrap script once for each to create their staff membership; the
  script grants super admin, so lower the role afterwards if needed).

## 5. Before opening to the public

- [ ] Legal: have `/terms` and `/privacy` reviewed by your advisor before
  public launch, especially the privacy contact and liability wording.
- [ ] Smoke test on production with real accounts (`npm run test:e2e` refuses
  non-local databases by design):
  1. Sign up as a Pro at `/pro/join`, add basic and payout details. Confirm it is live straight away.
  2. Pro turns on duty.
  3. Sign up as a customer, add an address in a served pincode, tell us what needs repair.
  4. Pro takes it from the pool, marks travel, arrival, work, completion.
  5. Pro records cash; customer sees the receipt on the job.
  6. Call the cron route with the bearer secret; expect HTTP 200 with a JSON summary (`email` reads `pending_integration` until Resend keys are set).
- [ ] Check `/admin/audit` shows the account and setting changes made above.
- [ ] Delete or suspend the test accounts.

## Not available at launch

Online payments, automated WhatsApp job updates, reverse geocoding and offline
mode are not built. Free WhatsApp click-to-chat support is available when
`NEXT_PUBLIC_DISPATCH_WHATSAPP` is set to a dedicated business number. Job emails
and SMS sign-in need keys or providers (see `docs/PROGRESS.md`). The landing page
doesn't claim any of the unavailable features.
