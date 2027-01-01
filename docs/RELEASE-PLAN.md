# Release plan: booking upgrade

How to take the review branch live, in order. **Nothing here has been done yet.**
Details for each service are in [DEPLOY.md](DEPLOY.md).

What was checked, requirement by requirement, is in [VERIFICATION.md](VERIFICATION.md).

**This is not production-ready until part A is finished.** So far every outside
service (Razorpay, WhatsApp, Gemini, Resend email, phone alerts) has only been
tested against stand-ins on a local copy.

Commands are for Windows PowerShell, run inside the project folder. They call the
Supabase tool through `node` because the folder name contains `&`, which breaks `npx`.

## A. Staging: try it with real services first

1. **Make a second, empty Supabase project** (free), same region as the live one. Never test on the live database.
2. **Load the database.** Get the review branch in a separate folder, link that folder to the *staging* project, and push:

   ```powershell
   node node_modules\supabase\dist\supabase.js link --project-ref YOUR_STAGING_REF
   ```

   ```powershell
   node node_modules\supabase\dist\supabase.js db push --remote
   ```

3. **Vercel → Settings → Environment Variables:** add the variables from part D for **Preview** only, with the *staging* Supabase URL and keys. Then redeploy the review branch. **Vercel builds a preview of this branch by itself on every push, so one already exists.** If your live Supabase values are also set for Preview, that preview is new code on the live database. Don't open or share it. Check Settings → Environment Variables now and untick **Preview** for the live values.
4. In staging Supabase → Authentication → URL Configuration, add the preview address.
5. **Do every test below and write down the result.**

| Test | Passed when |
|---|---|
| Full booking by phone: society, Pro, customer, admin (part I) | It ends with a rating and a recorded payout |
| Razorpay **test** keys: pay, fail a payment, close the browser right after paying, partial refund | Each shows correctly in Admin → Payments, and nothing is under "messages that weren't applied" |
| Direct UPI: pay ₹50, enter the number, find it in the bank | The Pro can't set off until you confirm it |
| WhatsApp: connect, STATUS, HUMAN, STOP, thank-you after a visit | The thank-you arrives once, only to a connected number |
| Gemini: Admin → Settings → Test, then ask about a booking and ask for a refund | It answers, and never claims a refund or a confirmation that didn't happen |
| Email: sign-up confirmation, password reset, a job email | They arrive, and not in spam |
| Phone alerts on one Android and one iPhone | An alert shows with the site closed |
| Microphone on Android Chrome and iPhone Safari (description and low rating) | The words appear and can be edited |
| Camera upload and location on a real phone | Photo shows on the job; the customer sees the Pro move |
| Restore of the backup from part B into another empty project, following part J | Your bookings and users are there, a new sign-up works, and a job photo can be uploaded |

Go on only when all rows pass, or when you decide to launch without that service and leave its keys empty.

## B. Back up the live database

Do this right before the release, after telling your team to stop working in Admin.

1. Link the main folder to the **live** project (`aqomiutmxlqeemmjtrns`) and check the name it prints.
2. Save structure and data:

   ```powershell
   node node_modules\supabase\dist\supabase.js db dump --remote -f backup-schema.sql
   ```

   ```powershell
   node node_modules\supabase\dist\supabase.js db dump --remote --data-only -f backup-data.sql
   ```

3. Check that both files are bigger than 0 KB and that `backup-data.sql` mentions `bookings` and `users`. Copy them somewhere safe. They hold customer data, so never commit or share them.
4. Write down the commit that is live (`0653f00` before this release). The restore needs it: these files hold your data, but **not** the photo and ID access rules, the sign-up trigger or the 5-minute job. Those come back from the migrations.
5. The files also don't include uploaded photos and IDs. The release doesn't touch those.

## C. Supabase migration order

1. See what is waiting:

   ```powershell
   node node_modules\supabase\dist\supabase.js migration list --remote
   ```

2. Only these may be missing on the live side, and they run in this order:

   | Order | File | What it does |
   |---|---|---|
   | 1 | `20261231001000_mk_push_help` | Phone alerts and help chat. Already applied if you did that step earlier |
   | 2 | `20261231001100_mk_societies` | Societies, checks, Pro approval, phone changes |
   | 3 | `20261231001200_mk_booking_flow` | Approval, visit payment, codes, payouts, ratings, alerts |
   | 4 | `20261231001300_mk_feedback_photos_insights` | Feedback, photos, AI suggestions |

   If anything else shows as missing, stop and ask.
3. Preview (changes nothing), and check it lists only those files:

   ```powershell
   node node_modules\supabase\dist\supabase.js db push --remote --dry-run
   ```

The real push is a step in part H.

### Next release: automatic Pro selection

`20261231001400_mk_auto_assign` was applied on 25 December 2026. It replaces functions only. No table changes and no rows change.

1. Take the backup (part B).
2. Preview: only `20261231001400_mk_auto_assign.sql` may be listed. Then push it.
3. Publish the matching app straight after. In between, the old Approve button shows an error; everything else works.
4. To go back to the old app, give it back its button in the Supabase SQL editor, then redeploy the previous Vercel deployment:

   ```sql
   GRANT EXECUTE ON FUNCTION public.assign_booking(uuid, uuid, text) TO authenticated;
   ```

## D. Environment variables and secrets

Vercel → Settings → Environment Variables → **Production**. Set these before the release; the full list is in DEPLOY step 3.

| Variable | Needed |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Yes, already set |
| `NEXT_PUBLIC_APP_URL` | Yes: `https://top-toggle.vercel.app` |
| `CRON_SECRET` | Yes, a long random string |
| `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` | Yes before opening to the public |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Only for online payment. Live keys only; test keys are ignored here |
| `RESEND_API_KEY`, `NOTIFICATIONS_FROM_EMAIL` | Only for job emails |
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_API_VERSION` | Only for WhatsApp |
| `WHATSAPP_TEMPLATE_SERVICE_THANKS`, `WHATSAPP_TEMPLATE_LANGUAGE` | Only after Meta approves the template |
| `GEMINI_API_KEY` | Optional, for AI answers |

Never put a secret in a name starting with `NEXT_PUBLIC_`, in the code, or in a chat.

## E. Payment configuration

1. Admin → Settings → Business UPI ID: replace the test ID (`success@razorpay` can't receive money) with your real one. Without a working UPI ID or Razorpay, no Pro can set off.
2. Decide who checks payments each day: Admin → Visit charges to confirm, Payouts to Pros to pay shares.
3. Razorpay, once your business is approved there: live keys in Vercel, webhook `https://top-toggle.vercel.app/api/webhooks/razorpay` with the events listed in `.env.example`, then redeploy, pay a small real amount and refund it.

## F. WhatsApp template

1. In Meta, add WhatsApp to an app, register the number and make a permanent token (DEPLOY step 7).
2. WhatsApp Manager → Message templates: create `service_thanks` in English, no variables, with the text in DEPLOY step 7. Submit it and wait for approval.
3. Set the variables from part D and the webhook `https://top-toggle.vercel.app/api/webhooks/whatsapp`, field `messages`.
4. Until this is done the app sends nothing and says so in Admin → Settings.

## G. Email verification

1. Supabase → Authentication → SMTP: add your own sender (Resend works) on a domain you own. Supabase's built-in sender is only for testing.
2. Authentication → URL Configuration: Site URL `https://top-toggle.vercel.app`, redirect `https://top-toggle.vercel.app/**`.
3. Then turn on Authentication → Providers → Email → **Confirm email**. Turn it on only after SMTP works, or nobody can sign up.
4. Sign up with a new address and check the email arrives.

Do this before the public can use the site. While it is off, anyone can sign up with an address that isn't theirs, including a future society admin's.

## H. Release order

Choose a quiet hour with no visits under way. New bookings fail for a few minutes between steps 3 and 5.

1. Finish parts A, B, C, D and G.
2. Tell Pros and staff: from now on a Pro needs a society's approval to get jobs.
3. Update the live database:

   ```powershell
   node node_modules\supabase\dist\supabase.js db push --remote
   ```

   If a file fails, that file changes nothing. Stop there and see part J.
4. Straight after, merge the review branch into `main`. Vercel builds and publishes it.
   This order matters: the new app can't run on the old database.
5. Vercel → Deployments: wait for **Ready**. Then open the site and Admin.
6. Do the setup below, then the smoke tests.

**Society admin setup**

1. Admin → Societies → Add a society, with its pincode.
2. The society's admin signs up on the site with their own email. They can't be your staff or a Pro.
3. Check by phone that the account is theirs. Then approve their request in Admin → Societies (or add their email under that society).
4. Look through "Checks before approval". Photo ID and photo match are marked Safety. Mark others, such as a police check, if they should also hold back visits already given out.

**Pro verification and approval**

1. Each Pro opens Pro → Societies and applies. This includes Pros you approved earlier: **they get no new jobs until a society approves them.**
2. The society admin opens the photo ID, calls the phone number, does every check and approves.
3. The Pro turns on "available". Admin → Time slots should now show free times.

**Alerts:** Admin → Settings → Alerts for your team. The starting values are 15 min for approval, 30 min late, 120 min over time, 60 min for payments and 24 h for refunds and bills.

## I. Smoke tests after the release

Use your own accounts and a real ₹50.

1. Home page, sign-in and Admin open, on a phone too.
2. Customer books with a description and a photo. The ID looks like `TT-20261225-01`.
3. Admin approves. The system gives it to an eligible Pro, who can't set off yet.
4. Customer pays ₹50 and enters the UPI number. Admin finds it in the bank and confirms it.
5. Pro sets off. A wrong arrival code is refused, the right one works.
6. Pro can't finish without a photo. After the photo, the completion code closes the job.
7. Customer books again before rating: it is accepted, and the page asks for the rating before payment. A 2-star rating needs a reason.
8. Customer asks to cancel an approved booking. Admin decides.
9. Admin → Payouts shows ₹30 for the Pro. Record it.
10. Send a feedback message and see it in Admin → Feedback.
11. Supabase → Integrations → Cron: `tt_sweep_jobs` ran in the last 5 minutes. Admin → Audit shows what you did.
12. Supabase → Advisors → Security: no table without row level security.

Watch Vercel → Logs and Admin → Notifications for the first day.

## J. Rollback and recovery

| What happened | What to do |
|---|---|
| A migration failed (step 3) | Nothing from that file was saved. **If `001200` hasn't been applied**, the old site keeps working: don't merge, fix the cause, push again. **If `001200` was applied and `001300` failed**, bookings are off until it is fixed, so fix and push at once, or restore |
| The Vercel build failed after the database update | The old site stays up but can't take bookings. Fix the build and push again |
| The new site has a bad bug, database is fine | Fix it and deploy again. Vercel's "Instant Rollback" alone doesn't help: the old app can't book on the new database |
| Something is badly wrong **before** customers use the new flow | Go back fully: restore the backup (below), then put the previous version back on Vercel with the new project's keys |
| Something is badly wrong **after** real bookings were made | Don't restore: you would lose them. Take a new backup, then fix forward |
| Razorpay, WhatsApp, email or Gemini misbehaves | Remove its keys in Vercel and redeploy. The app goes on without it. Direct UPI still works |

### Restoring

Rehearsed on a local Supabase with today's live structure and test data: every table, permission, trigger, file rule and job matched, sign-up worked, and the release then applied on top. Not yet done on supabase.com, so do it once in staging.

Always restore into a **new, empty** Supabase project. Keep the damaged one until everything is checked.

1. Get the code at the commit you wrote down in part B, in a separate folder, and link that folder to the new project.
2. Build the structure with its migrations:

   ```powershell
   node node_modules\supabase\dist\supabase.js db push --remote
   ```

3. Clear the starting rows, which are also in the backup. The file is in the release branch. It stops by itself if the project has any user or booking:

   ```powershell
   node node_modules\supabase\dist\supabase.js db query --remote -f supabase\recovery\empty-new-project.sql
   ```

4. Load the data. This needs `psql` (from the PostgreSQL installer) and the new project's connection string from Supabase → Connect:

   ```powershell
   psql "YOUR_NEW_PROJECT_CONNECTION_STRING" -v ON_ERROR_STOP=1 --single-transaction -f backup-data.sql
   ```

5. Put the new project's URL and keys in Vercel, redeploy the matching version, and set up Authentication again (part G). Everybody has to sign in again; passwords keep working.
6. Copy the uploaded files across from the old project's Storage. The backup only has their names.

`backup-schema.sql` is for reference. Don't build a project from it: photos and new sign-ups wouldn't work.

If your Supabase plan has daily backups, Dashboard → Database → Backups is easier.

## Next release: society admins ask for access on the website

`20261231001500_mk_society_requests` was applied on 26 December 2026. It adds one table (`society_access_requests`), three functions and one trigger. No existing row changes, and the app that is live now keeps working with it.

1. Back up, then preview: only this file may be listed. Then push it.
2. Publish the app. The new app needs the table, so the database goes first.
3. Going back: redeploy the previous version. The table can stay.

## Next release: society admins add Pros by link, and a demo site

`20261231001600_mk_invite_links` was applied on 26 December 2026. It adds three columns to `society_invites` and two functions. Existing approvals and bookings don't change, and the app that is live now keeps working with it. Back up, preview (only this file), push it, then publish the app.

**Demo sign-in on the live site.** One private link, `/demo?code=...`, opens four buttons with no sign-in form. The code holds a fingerprint of the link only, in `src/lib/demo.ts`. Opening the link again signs out and switches person. The first tap adds the demo people, a society called Demo Heights and one booking to the live database. The demo admin is a full admin: never share the link.

**Before the first real customer:** set `DEMO_LOGIN=off` in Vercel and redeploy, switch **Demo Heights** off in Admin → Societies (its Pros then can't get jobs), and turn off **Demo Admin** in Admin → Team & roles.

`DEMO_LOGIN=on` is the open version for a separate test site. It is refused on the live website and the live database.

**Region.** `vercel.json` runs the app in Dublin (`dub1`), beside the database in Ireland (`eu-west-1`). If the database moves, change both together.

## Next release: free alerts

`20261231001700_mk_free_alerts` was applied on 26 December 2026. It adds one table (`alert_worker`), two timers and two alerts, and makes email a fallback. No booking or payment changes, and the app that is live now keeps working with it. Steps, costs and what is untested: `docs/ZERO-COST-NOTIFICATIONS-PAYMENTS.md`.

## Next release: society admins add a Pro with the complete verification

`20261231001800_mk_society_adds_pro` was applied on 1 January 2027, together with `001900`. It adds five columns to `society_invites`, one table (`society_invite_documents`), two file rules, one trigger and the functions behind the new form. Existing Pros, approvals and bookings don't change, and the app that is live now keeps working with it. Back up, preview (only this file), push it, then publish the app.

- **The society admin** fills in contact, work, area, photo ID, every required check with a note, and confirms the Pro agreed. Then they send the private link.
- **The Pro** makes their own account, checks the details and adds their own UPI ID.
- **The society admin** still presses Approve. The saved checks are used only if the Pro opened that link (or has the confirmed email) and kept the same name and phone number. Otherwise every check starts empty.
- Changing a name or phone number before approval clears the identity, photo and phone checks.
- Photo IDs from links that were removed, declined or never used are deleted by the daily job. The link works for 30 days.

`20261231001900_mk_faster_reads` goes with it. It makes free times and staff pages fast with a lot of data: the read rules look up who is asking once instead of for every row, one index is added, and the functions behind free times are rewritten. It changes no data, no access and no booking rule. The website needs no change for it.

### Steps for this release

1. **Back up the live database** (part B). The commit to write down is `f9f7f73`. The migration changes no existing booking, payment, user or Pro, but the backup is still required.
2. **Preview, then update the database.** The preview must list only `20261231001800_mk_society_adds_pro.sql` and `20261231001900_mk_faster_reads.sql`. If it lists anything else, stop. Do it at a quiet time: the second one holds up bookings for a moment while it adds an index.
3. **Publish the app** only after that. In the other order, "Add a Pro" fails until the database is updated.

### Going back

| What happened | What to do |
|---|---|
| The migration failed | Nothing from the file was saved. The live site keeps working. Don't publish the app |
| The database is updated but the new site is bad | Vercel → Deployments → the one for `f9f7f73` → Instant Rollback. **Leave the database as it is.** The live version was tried on the updated database: booking, payment, approval and adding a Pro the old way work |
| Data is damaged | Restore the backup (part J). Don't do this for a problem with the website only: bookings made since the backup would be lost |

Don't undo the migration by hand. Removing its table would lose the photo IDs that societies added.

## Next release: small photos, photo clean-up and new movement

Published (`0493302`) and applied on 1 January 2027, app first.

**This one goes the other way round: publish the app first, then update the database.** `20261231002000_mk_photo_cleanup` stops booking photos over 1 MB. The app that was live before sends photos at full size, so customers using it couldn't book. The new app makes them small, and works before and after the update.

- **Every photo is made smaller on the phone before it is sent.** Job photos, payment screenshots and feedback pictures: at most 1,600 pixels and about 500 KB. Photo IDs: 2,200 pixels and about 1 MB, so they stay readable. Profile photos: 800 pixels. Hidden details, such as where a photo was taken, are dropped.
- **Job photos are deleted 7 days after the job is closed or cancelled.** They stay longer while a complaint is open (and 7 days after it is settled), while a visit charge is being checked or refunded, and while the work is unpaid (up to 60 days). Photos picked for a request that was never sent go after 7 days. The daily job does it, and the activity log keeps one line per job.
- Payment screenshots, photo IDs and profile photos are not part of this clean-up.

### Steps

1. Publish the app, and check that a booking with a photo works.
2. Back up the database. **The backup holds no photos**, and deleted photos can't be brought back. The first run also deletes photos of old jobs. Save any you need first.
3. Preview: only `20261231002000_mk_photo_cleanup.sql` may be listed. Then push it.

### Going back

Before rolling the app back to an older version, set the size limit of the `booking-media` bucket back to 8 MB (Supabase → Storage → booking-media → Edit). To stop the clean-up only, run `DROP FUNCTION public.booking_photos_to_delete();`. The daily job then skips it and does the rest.

## Next release: simple jobs approved automatically

`20261231002100_mk_auto_approve` is **not applied to the live database yet**. Usual order: back up, preview (only this file), push it, then publish the app. The app that is live now keeps working with it.

**It is off until somebody turns it on** in Admin → Settings → Automatic approval. There the admin picks the problems, a highest price and whether first-time customers count.

A new request skips our team only when all of this is true:

- it is switched on, the problem is picked, and its rate-card price is fixed and within the limit
- it is not urgent, mentions no danger (gas, sparks, shock, smoke, flooding and so on) and isn't written in an Indian script, which the danger check can't read
- the customer has had a job finished before (can be switched off), has no unpaid visit, no open complaint, and isn't on our team
- a society-approved Pro who passes every usual check is free at that time

Otherwise it waits for our team, as before. So does every new time and every job a Pro gives back. The customer still pays the visit charge, and our team still checks that payment.

**For approval:** once approved, a customer can't cancel alone any more; they ask our team. With automatic approval that starts the moment they send. The last page of the form says so before they send.

**To stop it:** switch it off in Settings. Nothing else changes, and jobs already approved stay as they are.
