# Zero-cost notifications and payments

Checked 26 December 2026. Branch `feature/zero-cost-notify-pay`. Live since 26 December 2026.

**How far to trust the prices.** The provider pages could not be opened from the build machine. Prices come from what those pages showed in web search.
**V** = the provider's own page. **T** = another site, or sources disagree. **A** = our own estimate. Open the linked page before you sign up or pay. We assume $1 = ₹90 (A).

## Short answer

| Question | Answer |
|---|---|
| Can alerts be free? | **Yes.** Alerts in the app and on the phone need no provider, no account and no fee. |
| Can the ₹50 / ₹150 be collected with no monthly fee? | **Yes, in two ways.** Direct UPI (no gateway fee, checked by hand) or a gateway (no monthly fee, but a fee on each payment). |
| Is there a free *and* automatic way to check a UPI payment? | **We found none we could confirm.** PhonePe's gateway advertises free UPI, but as a limited offer. |
| What can't be avoided? | Hosting. Vercel's free plan is not allowed for a business, and Supabase's free plan pauses and has no backups. About **$45 (₹4,050) a month plus a domain**. |

## 1. Notifications

### What we have and recommend

| Channel | Role | Monthly fee | Truly free? | Limits |
|---|---|---|---|---|
| In the app (Supabase table) | **Core** | ₹0 | Yes, inside the Supabase plan you already need | Shown while the app is open, checked every 30 seconds |
| Phone and browser alerts (Web Push, our own VAPID key) | **Optional extra** | ₹0 | Yes. Google, Apple, Mozilla and Microsoft deliver them, no account needed for our set-up | The person must allow them. **iPhone: only after "Add to Home Screen", iOS 16.4 or later** (V) |
| Email (Resend) | **Fallback** | ₹0 on the free plan | **Free tier only**: 100 a day (V), 3,000 a month (V) | Needs your own domain. Not set up on the live site |
| WhatsApp messages we start | Not recommended now | ₹0 | No, charged per message | Needs Meta approval |
| SMS | Not recommended now | varies | No | Charged per message, plus DLT registration in India |

**Supabase Realtime** was considered and not used. The free plan allows 200 people at once and 2 million messages (V), and going over needs a paid plan. A check every 30 seconds does the job with no extra limit. The phone alert is the instant part.

### Your nine events

| Event | In app | Phone | Email if missed | Who gets it |
|---|---|---|---|---|
| Booking confirmation | **New** | **New** | Yes | Customer |
| Approval or rejection | Yes | Yes | Yes | Customer |
| Pro assignment | Yes | Yes | Yes | Customer, Pro |
| Pro on the way, arrived | Yes | Yes | Yes | Customer |
| Payment confirmed or not found | Yes | Yes | Yes | Customer. The Pro is told "you can set off" |
| Estimate sent, approved or refused | Yes | Yes | Yes | Customer, Pro |
| Job completed | Yes | Yes | Yes | Customer |
| Rating reminder | **New**, once, a day after the visit | **New** | Yes | Customer who hasn't rated |
| Cancelled or changed | Yes | Yes | Yes | Customer, Pro, our team |

People are not alerted about their own actions. The booking confirmation is the one exception, because it is a receipt.

### What was wrong, and is fixed

1. **No confirmation after booking**, and no reminder to rate later.
2. **Phone alerts could wait.** Alerts raised by the database timer (a late Pro, a waiting payment) went out only when somebody opened the site. Now the database wakes the site within about a minute, using `pg_cron` and `pg_net`, which come with Supabase. No outside scheduler is needed.
3. **Email would use up its free limit.** We counted about 15 emails per booking, so 100 a day was gone after about 6 bookings. Now an email goes out only when, after 10 minutes, the alert was neither read in the app nor shown on a phone. There is a fixed limit of 80 in 24 hours, so 20 remain for sign-in emails. Customers and Pros come before our own team. Alerts older than a day are never emailed.
4. **The timer's own log grew for ever** and would fill the free 500 MB database in the end. It is now cleaned every day.

### Sign-in emails are separate

Sign-up and password emails are sent by Supabase Auth, not by this code. Supabase's built-in sender allows **2 emails an hour, only to your own team, and is not meant for production** (V). For real customers: buy a domain, verify it in Resend, and enter Resend's SMTP details in Supabase → Authentication → Emails. Both kinds of email then share the same 100 a day.

Brevo is the alternative: 300 a day free (V). We found no statement about business use of its free plan, so read its terms first. The app's email code works with Resend only.

### Privacy

- Each person can read only their own alerts, and can change only whether they are read. This is enforced by the database (RLS) and tested.
- The text of a phone alert is encrypted for that phone. The push service can't read it.
- The key that lets the database wake the site is made inside the database. No user can read it, and it is never shown.

## 2. Payments

### The options

| Option | Set-up | Monthly | Per payment | Checked automatically? |
|---|---|---|---|---|
| **Direct UPI** to your business UPI ID (QR or pay button). **Built and recommended to start** | ₹0 | ₹0 | ₹0 gateway fee. Bank charge: see below | **No.** Your team finds the money in the bank or UPI app |
| **Razorpay**. Built, needs your keys | ₹0 (V) | ₹0 (V) | 2% + 18% GST on the fee (V): **₹1.18 on ₹50, ₹3.54 on ₹150** | **Yes**, by a signed message from Razorpay |
| **PhonePe gateway**. Not built | ₹0 (V) | ₹0 (V) | Lists 1.99%, marked "Free*" as a limited offer (V). Its pages say UPI is free. End date and terms not found | Yes |
| **Cashfree**. Not built | ₹0 (V) | ₹0 (V) | About 1.95% (V, its own pages disagree about UPI) | Yes |
| Bank UPI API | varies | varies | Ask your bank | Usually, but it needs a business agreement. No price found |

**A gateway is not free.** "No monthly fee" and "free" are different: each payment costs something unless the provider confirms otherwise in writing.

**Bank charge on UPI.** Payments to a business up to ₹2,000 have no charge. Above ₹2,000 a 0.4% charge was announced for 15 October 2026, with small businesses receiving up to ₹1 lakh a month exempt. Sources disagree on whether it has started (T). Your ₹50 and ₹150 are far below ₹2,000 either way. A large repair bill might not be.

**Use a business UPI ID, not a personal one.** Google Pay for Business, Paytm and BharatPe advertise free business UPI IDs (V, their own pages; the limits differ). A personal ID is meant for payments between people. We did not find the exact rule, so ask your bank. Test the pay button on a real phone, because some UPI apps may refuse web pay links to personal IDs (A).

### Why direct UPI can't be automatic

The money goes straight from the customer's bank to yours. Neither bank tells our site. The customer's screen, a screenshot or a 12-digit number are only claims. Real proof is a message from a gateway or a bank, or a person looking at the account. Apps that read bank SMS messages or log in to your bank for you are not used: they are unsafe and may break the bank's rules.

### How a direct UPI payment works in the app

1. The booking is approved. The customer sees the exact amount, set by the server: ₹50 or ₹150.
2. They pay, then enter the 12-digit UPI number. The status becomes **Submitted, being verified**. **The Pro still can't set off.**
3. Your team opens Admin → Visit charges and finds that number and amount **in the bank or UPI app, not in the screenshot**.
4. *Received*: a receipt is made, the customer is told, and the Pro can set off. *Not received*: the customer sees why and can send the right number.

**Rules for whoever checks**
- Match all three: UPI number, amount and date.
- If you can't find it, wait a few minutes and look again. Never confirm from a screenshot.
- Check quickly. Nobody can set off until you do, and an urgent customer is waiting. After the time set in Settings, the app reminds your team.
- Nobody can confirm a payment for their own booking.
- Once a week, compare the bank statement with Admin → Payments.

### Statuses

| You asked for | In the database | Shown as |
|---|---|---|
| Pending Payment | `due` | Payment pending |
| Submitted for Verification | `checking` | Submitted, being verified |
| Payment Verified | `paid` | Payment verified |
| Payment Failed | `visit_payments.status = 'rejected'`; the charge goes back to `due` | Payment failed |
| Refund Pending | `refund_due` | Refund pending |
| Refunded | `refunded` | Refunded |

There are also "Not due yet" (before approval) and "Removed" (staff cancelled the charge, with a reason). No new table was made: these already existed, and only the names shown have changed.

### What protects the money (already there, tested again)

- Customers can't change a status. Every change goes through a database function that checks who is asking.
- One UPI number can be used once, across all bookings. One open claim per booking, five tries at most.
- Repeated taps or repeated gateway messages record one payment.
- The amount is never taken from the browser.
- Every decision is in the audit log with the person, the time and the UPI number.
- Secret keys stay on the server. Customers never see how a charge is shared.

**Refunds** on direct UPI are sent by hand from your UPI app, then recorded with the reference.

## 3. Cost by size

Assumes the visit charge only, all at ₹50 (A). Repair bills paid online add 2.36% each with Razorpay.

| A month | 0 to 50 bookings | 50 to 200 | 200 to 1,000 |
|---|---|---|---|
| In-app and phone alerts | ₹0 | ₹0 | ₹0 |
| Email | ₹0 | ₹0 | ₹0 if most people read alerts in the app; otherwise about $20 (T) |
| Vercel Pro (V) | $20 | $20 | $20 plus any extra use |
| Supabase Pro (V) | $25 | $25 | $25 plus any extra use |
| **Fixed total** | **about ₹4,050** | **about ₹4,050** | **about ₹4,050 to ₹5,850** |
| Direct UPI fees | ₹0 | ₹0 | ₹0 |
| *or* Razorpay on the visit charge | up to ₹59 | up to ₹236 | up to ₹1,180 |
| Checking by hand, 2 minutes each (A) | up to 1.7 hours | up to 6.7 hours | up to 33 hours |

**When to switch to a gateway:** at about 200 bookings a month, or as soon as urgent customers wait for a check. At 1,000 bookings, about ₹1,180 replaces about 33 hours of work.

A domain is extra; its price depends on the seller.

## 4. What needs no paid service, and what does

**Works with no paid integration:** booking, approval, automatic Pro selection, every in-app alert, phone alerts, direct UPI with a check by hand, receipts, refunds recorded by hand, ratings, reports.

**Will cost something**
- **Hosting.** Vercel says all commercial use needs a paid plan (V). Supabase Free pauses after a week without activity and has no automatic backups (V). While you are only testing, the free plans can do.
- **A domain**, for email.
- **A gateway**, a fee on each payment, if you want automatic checks.
- **SMS or WhatsApp messages you start**, if you ever want them.

## 5. Risks

| Risk | What reduces it |
|---|---|
| A customer sends a false UPI number | It never counts until your team finds the money |
| Your team confirms from a screenshot | The page says to look in the bank. Follow the rules above |
| Slow checks delay urgent visits | An "URGENT" alert to staff, a reminder, and a gateway later |
| Someone changes your business UPI ID | Only an admin with that right can, and it is logged. Check it weekly |
| Someone refuses phone alerts, or uses an iPhone | The booking page always shows the current state, and email covers what was missed |
| Email limit reached | Alerts stay in the app. Admin → Notifications shows what was not sent |

## 6. Cheapest safe setup for launch

1. Vercel Pro and Supabase Pro.
2. In-app and phone alerts (nothing to set up).
3. A free **business** UPI ID in Admin → Settings. Pay yourself ₹1 to test it.
4. A domain and Resend's free plan, first of all for sign-in emails.
5. Add Razorpay, or PhonePe if it confirms free UPI in writing, when checking by hand takes too long. Razorpay stays in the code, switched off until its keys are set.

## 7. Tested, and not tested

**Tested on a local copy, with stand-ins for Resend and the push services:** each event reaches only the right person; the database wakes the site through the real `pg_net`; email only when missed; the daily limit with six workers at once; read and write rules; duplicate, refused and repeated payments; the Pro blocked until payment is confirmed; the upgrade changing no existing booking or payment.

**Not tested:** a real phone alert on Android or iPhone from the live site, real email, a real UPI payment, real Razorpay, and `pg_net` on your live Supabase project.

## Going live

1. Back up. Then push `20261231001700_mk_free_alerts.sql` (it must be the only file listed).
2. Publish the app. It registers its address by itself the first time somebody uses it.
3. Allow alerts on your own phone, close the site, and make a test booking from another device.

Going back: redeploy the previous version. The database changes can stay. To stop the wake-ups: `SELECT cron.unschedule('tt-wake-alerts');`

## Sources

- UPI charges: [NPCI FAQ](https://www.npci.org.in/uploads/FA_Qs_Merchant_Discount_Rate_MDR_on_Select_UPI_P2_M_Transactions_Updated_15_October_2026_a1f433513f.pdf), [PIB](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2310586&reg=48&lang=2), [Kotak](https://www.kotak.bank.in/en/stories-in-focus/accounts-deposits/current-account/upi-rules-for-consumers-and-merchants.html), [Razorpay on the delay](https://razorpay.com/learn/upi-transaction-charges/)
- Gateways: [Razorpay](https://razorpay.com/pricing), [PhonePe](https://www.phonepe.com/business-solutions/payment-gateway/pricing/), [Cashfree](https://www.cashfree.com/payment-gateway-charges/)
- Business UPI: [Google Pay for Business](https://support.google.com/pay/business/answer/9054423?hl=en), [Paytm](https://paytm.com/blog/payments/upi/merchant-upi-account-charges-benefits-how-it-works)
- Email: [Resend limits](https://resend.com/docs/knowledge-base/resend-sending-limits), [Resend pricing](https://resend.com/pricing), [Brevo free plan](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan), [Supabase sign-in email](https://supabase.com/docs/guides/auth/auth-smtp)
- Hosting: [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Vercel pricing](https://vercel.com/pricing), [Supabase pricing](https://supabase.com/pricing), [Supabase Realtime limits](https://supabase.com/docs/guides/realtime/limits), [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)
- Phone alerts: [Apple on web push](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers), [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
