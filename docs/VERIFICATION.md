# Release verification

Checked on a local Supabase with every migration applied from empty, and on a
restored copy of the live structure. **"Pass" means it works there. It does not
mean an outside service was used**: those were stand-ins, listed below.

Suites: D = `supabase/tests` (file number), R = `scripts/db-race-test.mjs`,
E = `scripts/e2e` (file), U = `tests/unit`. Migrations: S = `…001100_mk_societies`,
B = `…001200_mk_booking_flow`, F = `…001300_mk_feedback_photos_insights`.

## Requirements

Severity is what a remaining limit could cost. "Blocks" says whether it stops a launch.

| Requirement | Where it is enforced | Tested by | Result | Left to do | Severity | Blocks |
|---|---|---|---|---|---|---|
| Rate-card or custom request | `create_booking` (B) | D92, E marketplace, first-booking | Pass | | | No |
| Description and photo required | `create_booking`, draft photo check | D92, E bookings | Pass | | | No |
| Flat and building required | `save_address`, `create_booking` | D92, E marketplace | Pass | | | No |
| Speech-to-text | `voice-textarea.tsx`, Permissions-Policy | E bookings (stand-in), hardening | Partial | Real phone and voice. Was blocked by our own header until this check | Medium | No, typing works |
| Booking ID `TT-YYYYMMDD-01`, unique | `tt_next_booking_reference`, unique column | D92, R | Pass | Day follows the time zone in Settings (Asia/Kolkata) | | No |
| History and 11-step tracker | `my_bookings`, `components/booking` | E marketplace, screens | Pass | | | No |
| Cancel before approval only; then a request | `transition_booking`, `request_cancellation`, `decide_cancellation` | D92, E access, bookings | Pass | | | No |
| No way round validation through the API | Functions only; no direct write rights on jobs or money | D40, E access, sweep | Pass | | | No |
| Pro needs a society's approval | `tt_pro_cleared` (S), `assign_booking` | D92, E marketplace, access | Pass | Someone at the society must really do the checks | High | Needs setup |
| Society admin limited to own society | `society_decide`, `society_set_check`, storage rule | D92, 93, E access | Pass | | | No |
| Other society's Pro: approval, reason, area | `approve_society_change`, `tt_pro_in_area` | D94, E rules | Pass | | | No |
| Society closes | `tt_society_closed` | D94, E rules | Pass | | | No |
| New checks, promised visits | `tt_visit_concern`, `recheck_since` | D94, E rules | Pass | | | No |
| Phone change during a job | `request_phone_change`, `decide_phone_change` | D94, E rules | Pass | New number is checked by a call, not a code | Medium | Owner decides |
| Staff review, eligible Pros only | `approve_booking`, `tt_eligible_pros` | D92, D96, E marketplace, R | Pass | | | No |
| Today first, then history | `app/admin/jobs` | E bookings | Pass | | | No |
| Staff can't decide on their own booking | `tt_not_own`, money triggers | D94 | Pass | Two low-risk gaps: own feedback status, resending own completion code | Low | No |
| Audit log | `tt_audit` | D30, 94 | Pass | | | No |
| ₹50 / ₹150, amount from the server | `visit_charge`, `create_booking` | D50, 92, E bookings | Pass | | | No |
| Split ₹20/₹30 and ₹100/₹50, hidden from customers | `booking_fee_splits` | D92, E marketplace, bookings | Pass | | | No |
| Digital payment before the Pro sets off | `tt_require_visit_payment` trigger | D92, E access | Pass | Finance can waive it with a reason (logged) | | No |
| Direct UPI | `submit_visit_payment`, `review_visit_payment` | D92, R, E marketplace | Pass | Staff match each payment in the bank by hand. The live UPI ID was last set to a test one | High | **Yes, until a real ID is saved** |
| Razorpay: signature, amount, repeats, refunds | `api/webhooks/razorpay`, `tt_gateway_capture` | D60, U, E marketplace | Partial | Never run against Razorpay | High | Only online payment |
| Arrival code | `confirm_arrival_code` | D92, R, E access | Pass | No time limit; ends when used. 5 wrong tries lock it | Low | No |
| Completion code and photo | `confirm_completion`, `add_booking_attachments` | D92, R, E access | Pass | 30 minutes, hashed, 5 tries | | No |
| Estimates | `submit_estimate`, `decide_estimate` | D10, 90, E marketplace | Pass | | | No |
| Rating, reason at 3 or less | `submit_review` | D92, R, E rules | Pass | | | No |
| Rate before paying for the next visit | `tt_require_rating` | D94, E rules | Pass | Free revisits don't wait | | Owner decides |
| Alerts, no repeats, limits in Settings | `tt_sweep_jobs`, `tt_alert_once` | D94, R | Pass | | | No |
| Works without browser notifications | `components/notifications` | D95, E alerts-help | Pass | Alerts on a real phone | Low | No |
| Support and feedback, no AI call | `api/feedback`, help chat | D94 feedback, E bookings, alerts-help | Pass | | | No |
| WhatsApp thank-you after completion | `lib/whatsapp` | D94 feedback, E bookings | Partial | Never sent by Meta; template not approved | Low | No, stays off |
| Help chat knows the booking, invents nothing | `lib/help`, `lib/whatsapp/replies.ts` | U, E alerts-help | Partial | Not run with real Gemini | Medium | No, free answers work |
| Admin suggestions from real data | `admin_insights` (F) | D94 feedback, U | Pass | Needs enough bookings to say anything | | No |
| Four roles, phone and desktop | all pages | E screens | Pass | 170 page views, 0 broken links | | No |
| Accessibility | all pages | axe (WCAG 2.1 AA), keyboard sign-in and chat | Pass after fixes | Not tried with a screen reader | Low | No |

## Security

- Own sweep as customer, Pro, society admin, signed-in stranger and visitor over every table and callable function: nobody read or changed another person's data.
- Row-level security on every table. The old v1 tables are open to the server only.
- No open critical or high code finding. Found and fixed here: microphone blocked by our own header (medium), restore steps that lost file rules (high for recovery).
- No secret in the repository's history or in browser files. The repository is **public**.
- Open: email addresses are unproven until Confirm email is on (**high, blocks opening to the public**). No CAPTCHA. The content policy allows inline scripts.

## Outside services

| Service | Live today | Tested with | Needs | Blocks launch |
|---|---|---|---|---|
| Razorpay | Off (the webhook answers "not configured") | Stand-in | Business approval, 3 keys, webhook | No, direct UPI works |
| Direct UPI | Last set to a test ID (not checked) | Real screens, no real money | Real UPI ID, somebody to check the bank | **Yes** |
| Email sender, Confirm email | Off | Local mailbox | Domain, SMTP in Supabase, Resend key for job emails | **Yes, before the public** |
| WhatsApp | Off ("not configured") | Stand-in | Meta app, number, 5 values, approved template | No |
| Gemini | Key added by the owner; not checked here | Stand-in | Admin → Settings → Test | No |
| Speech-to-text | Blocked on the live site today; allowed in this release | Microphone opens in Chromium; speech itself not tested | Real phone | No |
| Phone check by SMS | None | Not applicable | SMS provider if wanted | Owner decides |
| Phone alerts | Not checked | Stand-in | One Android, one iPhone | No |

## Migrations

| Check | Result |
|---|---|
| From empty | Pass |
| Upgrade of the live structure (`0653f00`) with test data | Pass; bookings, payments and users unchanged |
| Backup, restore into an empty project, then upgrade | Pass locally with the steps in RELEASE-PLAN part J |
| On a hosted staging project | **Not done**: none exists |
| History of the live database | **Not checked**: no access. Run `migration list --remote` |

## Needs the owner's yes

1. The first Pro who really arrived keeps their share when a job is taken back.
2. A second Pro's share is paid by the platform (₹30, or ₹50 if urgent), one by one, by finance.
3. A new phone number is checked by a call instead of an SMS code.
4. Free revisits don't wait for a rating.
5. The visit charge is digital only. The **repair bill** can still be paid to the Pro in cash or UPI when Razorpay is off.
6. Finance can waive a visit charge with a reason. The Pro then earns nothing for that visit.
7. Staff can confirm an arrival or close a job without the code, with a reason, when the customer's phone is dead.
