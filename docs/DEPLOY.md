# Deploy checklist

Production = one Supabase project + one Vercel project. Work top to bottom;
each step says how to check it.

**Releasing the booking upgrade? Follow [RELEASE-PLAN.md](RELEASE-PLAN.md).** This page has the details behind it.

**Accounts, keys, costs and business steps: [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md).**

Checked already: `npm run build` succeeds, and the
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
- [ ] Know what the `20261231*` migrations change for existing data:
  - **Pros approved automatically by the old flow (no staff approver on
    record) become Pending** and must upload a photo ID and be verified before
    they can take new work. Jobs they already hold can be finished. Count them
    first, and warn them:

    ```sql
    SELECT count(*) FROM public.pros WHERE status = 'approved' AND approved_by IS NULL;
    ```

  - New bookings carry the ₹50 visit charge. Existing bookings don't.
  - Nothing is deleted. There are no down-migrations: to undo, restore the backup.
  - Deploy the matching app version straight after. The old app can't create
    bookings against the new schema, because it doesn't send the accepted charge.
  - `20261231000900_mk_audit_hardening.sql`: **deploy the new app first, then
    apply it straight after.** The new app works on the old schema; the old app
    can't read a Pro's payout details on the new one. It adds one table
    and one column, replaces functions and policies, and deletes no rows. WhatsApp
    chats that were linked without a code have to connect again. Staff accounts
    can no longer have an active Pro profile; if this returns anyone, deactivate
    that Pro profile:

    ```sql
    SELECT p.id FROM public.pros p JOIN public.staff_members s ON s.user_id = p.user_id WHERE p.status <> 'deactivated';
    ```

  - `20261231001100`, `001200` and `001300` (societies, new booking flow, feedback):
    **apply them and deploy the matching app together**, at a quiet time. The old app can't
    make bookings on the new schema, and the new app needs it.
    - Requests still waiting for a Pro move to the new flow and wait for your approval. Jobs a Pro already has finish under the old rules.
    - **No Pro can be given a new job until a society has approved them**, including Pros
      staff approved earlier. Do step 4b the same day.
    - Nothing is deleted.
    - The visit time slots become one hour long (they were two). Change it in Admin → Settings.
    - **If one fails halfway:** each file is applied as a whole or not at all, so the database stays as it was
      before that file. Files that finished stay applied. Read the error, fix the cause and run the same `db push`
      again: it continues with the failed file. Never edit or re-run a file that already finished; add a new one.
    - **To go back:** before customers use the new flow, restore the backup and redeploy the previous Vercel
      deployment. After that a restore loses the bookings made since, so fix forward with a new migration.
      Rolling back only the app doesn't work: the old app can't book on the new schema.
  - If you have a local `20261230000000_visit_fee_razorpay_whatsapp_primitives.sql`
    from another tool, don't apply it. It isn't in this repository and overlaps
    these migrations.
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
  needs SMTP (below); the app handles both settings. **Turn it on before
  opening to the public:** until then anyone can sign up with someone else's address.
- [ ] Authentication → Email Templates: keep the default `{{ .ConfirmationURL }}`
  links. The app refuses `token_hash` links.
- [ ] Authentication → Attack Protection: turn on leaked-password protection if
  your plan has it. CAPTCHA needs a widget the app doesn't have yet, so leave it off.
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
  | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | optional | online payments, step 6 |
  | `WHATSAPP_*` (five) | optional | WhatsApp assistant, step 7 |
  | `WHATSAPP_TEMPLATE_SERVICE_THANKS` | optional | approved thank-you template, step 7 |
  | `GEMINI_API_KEY` (and `GEMINI_MODEL`) | optional, free | AI answers in the website's help chat. Test it under Admin → Settings. Google's free limits change; past them the chat uses its built-in answers |
  | `ANTHROPIC_API_KEY`, `WHATSAPP_AI_MODEL` | optional | AI replies in the help chat and that assistant |
  | `RESEND_API_KEY`, `NOTIFICATIONS_FROM_EMAIL` | optional | job emails; without them only in-app notifications go out |

- [ ] **Region.** Pages make several database calls, so run the app next to the
  database: Vercel → Settings → Functions → Region, the one closest to the
  Supabase project's region (Supabase → Project Settings → General). Mumbai is
  `bom1`. The default is Washington, D.C.
- [ ] Supabase → Project Settings → JWT Keys: use an asymmetric signing key, so
  a sign-in is checked in the app instead of by a call to Supabase.
- [ ] Phone alerts: apply `20261231001000_mk_push_help.sql`, open the site on a
  phone, tap Turn on under Alerts, close it, and post a job from another account.
- [ ] Scheduling. The job sweeper runs every 5 minutes in Supabase via
  pg_cron (migration `20261228000800`); check it under Integrations → Cron.
  `vercel.json` calls `/api/cron/notifications` once a day (Hobby allows no
  more; a more frequent schedule makes Vercel reject the deploy). That route
  re-checks online payments whose webhook was missed, retries unanswered
  WhatsApp messages and failed emails. Once any of those is on, call it every
  5 to 10 minutes from an external scheduler:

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

  For an account that already exists, check it belongs to that person, then add `--existing`.

- [ ] Sign in at `/admin`. Then, in order: Service areas → Services & pricing
  → Settings (business name and support contact appear on receipts) →
  holidays.
- [ ] Give other staff roles at `/admin/team` (they sign up first, then run
  the bootstrap script once for each to create their staff membership; the
  script grants super admin, so lower the role afterwards if needed).

### 4b. Societies

- [ ] Admin → Settings: save the UPI ID customers pay the visit charge to. Without it (or Razorpay) nobody can pay, so no Pro can set off.
- [ ] Admin → Societies: add each society with its pincode.
- [ ] Each society admin opens Society Admin Login, creates an account and says which society they manage. Check them by phone, then approve the request in Admin → Societies. Use someone who is not a Pro there and not on your staff.
- [ ] Ask each Pro to open Pro → Societies and apply.
- [ ] The society admin opens `/society`, goes through the checks and approves.
- [ ] Admin → Time slots: check that the coming days show free Pros.

## 5. Before opening to the public

- [ ] Legal: have `/terms` and `/privacy` reviewed by your advisor before
  public launch, especially the privacy contact and liability wording.
- [ ] Smoke test on production with real accounts (`npm run test:e2e` refuses
  non-local databases by design):
  1. Sign up as a Pro at `/pro/join`, upload a photo ID, apply to a society. Check they are not offered when you approve a booking yet.
  2. As the society admin, pass the checks and approve them. The Pro turns on duty.
  3. As a customer, book with a description and a photo. Approve it in Admin → Jobs.
  4. Pay ₹50 to the business UPI ID and enter the transaction number. Check the Pro can't set off, find the payment in your bank, then confirm it in Admin → Visit charges.
  5. Pro sets off, enters the arrival code, works, adds a photo, enters the completion code. The customer rates the visit. Record the Pro's payout.
  6. Call the cron route with the bearer secret; expect HTTP 200 with a JSON summary (`email` reads `pending_integration` until Resend keys are set).
- [ ] Check `/admin/audit` shows the account and setting changes made above.
- [ ] Delete or suspend the test accounts.

## Visit charge and dues from Pros

Apply `20261231000700_mk_visit_payment_and_dues.sql` to switch this on. The code runs without it; the feature stays off until then.

**Since `20261231001200` customers pay the visit charge to you before the visit, and you pay Pros their share** (Admin → Payouts to Pros). What follows is only for bookings made before it, and for Pros who still owe you or paid ahead (Payouts → Older dues).

- The customer paid the visit charge to the Pro at the door (UPI QR or cash).
- A Pro who collected a visit charge must pay the platform share before getting another job.
- UPI payments to a personal or business UPI ID can't be confirmed automatically. Check each transaction number in Admin → Dues from Pros.
- Apply `20261231000800_mk_dues_advance.sql` to let Pros pay ten visits ahead with one payment. Unused money shows under "Paid ahead" in Dues from Pros; return it if the Pro leaves, then record it there. It isn't your income until visits use it.
- A Pro can hold several jobs at once ("Max active jobs per Pro"), so the most they can owe is the share times that number. Set it to 1 to limit it to one visit.

## 6. Online payments (Razorpay)

Admin → Settings → Integrations lists what is still missing, gives the webhook
URLs for steps 6 and 7, and has a Test button that checks the keys with each provider.

Do this on a preview deployment with a separate Supabase project first.

- [ ] Create **test** API keys and a webhook in the Razorpay dashboard. URL
  `https://YOUR_DOMAIN/api/webhooks/razorpay`; events and variables are listed
  in `.env.example`. Use a separate random webhook secret.
- [ ] Also subscribe to the `payment.dispute.*` events. They appear in Admin → Payments.
- [ ] Finish a job, pay with a test method, and check: receipt on the job, one
  row under Payments, no "messages that weren't applied".
- [ ] Repeat with a failed payment, with the browser closed right after paying
  (the webhook must record it), a partial refund and a visit-charge refund.
- [ ] Switch to live keys and a live webhook, pay a small real amount, refund it.
  Test keys are ignored on the production site.

## 7. WhatsApp assistant

- [ ] In Meta for Developers, add WhatsApp to an app, register the business
  number, create a permanent system-user token, and copy the app secret.
- [ ] Set the five `WHATSAPP_*` variables, then add the webhook
  `https://YOUR_DOMAIN/api/webhooks/whatsapp` and subscribe to `messages`.
- [ ] Set `NEXT_PUBLIC_DISPATCH_WHATSAPP` to the same number.
- [ ] From a phone: HI, STATUS (must ask you to connect), connect from Account,
  STATUS again, HUMAN, reply from `/admin/whatsapp`, STOP.
- [ ] Optional AI replies: set `ANTHROPIC_API_KEY` and `WHATSAPP_AI_MODEL`,
  set a spend limit on the key, and try to make it claim something false.
- [ ] Thank-you after a completed visit: in WhatsApp Manager → Message templates, create one with no
  variables and submit it for approval. Suggested name `service_thanks`, language English, text:

  > Thank you for choosing Tap & Toggle! We hope your service experience was smooth. If you need assistance again, we're here to help. We appreciate your feedback.

  Once Meta approves it, set `WHATSAPP_TEMPLATE_SERVICE_THANKS` to its name and
  `WHATSAPP_TEMPLATE_LANGUAGE` to its language code (`en` if empty), and redeploy. Meta charges for template messages.
  Complete one booking with your own connected number and check it arrives once.
- [ ] Mention Razorpay, Meta and the AI provider in the reviewed privacy notice.

## Not available at launch

WhatsApp job updates other than the thank-you, reverse geocoding and offline mode are not
built. Job emails and SMS sign-in need keys or providers (see
`docs/PROGRESS.md`). The landing page mentions online payment only when live
keys are set.
