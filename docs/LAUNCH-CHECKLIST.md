# Launch checklist: services, accounts and business readiness

Checked against the code and the live site on 25 December 2026. Prices and rules come from web searches of provider
and government sites on that date, because the pages themselves could not be opened from the build machine. Check the
price on the provider's page before you pay. Nothing here is legal or tax advice.
**Must** means we advise it before launch. It does not mean a law requires it: section 3 lists what is still unverified.

**Verdict: not ready for real customers yet.** The code is built and tested, but the items marked **Must** below are open.
The new version is on the review branch. The live site still runs the old version.

Never paste a key, password or token into a chat, a screenshot or GitHub. Secrets go only into the provider's own
dashboard or Vercel → Settings → Environment Variables.

---

## 1. All services at a glance

| # | Service | What it does here | Launch | Status today | Cost |
|---|---|---|---|---|---|
| 1 | Supabase | Database, sign-in, photos and ID files | **Must** | Working live. New migrations not applied. Your plan and Preview use not confirmed | Free, or Pro $25/month |
| 2 | Vercel | Runs the website | **Must** | Working live, on the US region (`iad1`) | Hobby is non-commercial only. Pro $20/month |
| 3 | Your own domain | Web address, and needed to send email | **Must** (because of email) | Missing: the site uses `vercel.app` | Yearly, depends on the name |
| 4 | Sign-up and password emails (Resend through Supabase SMTP) | Confirms addresses, resets passwords | **Must** | Not confirmed; Confirm email was off when last checked | Free to 100 emails a day |
| 5 | Business UPI ID | Customers pay the visit charge to it | **Must** (or Razorpay) | You were using the test ID `success@razorpay`, which can't receive money | Free at most banks; ask yours |
| 6 | Privacy and grievance contact | Shown on the site | **Must** | **Missing: the live page says "to be published before launch"** | Free |
| 7 | Scheduled worker (`CRON_SECRET`) | Retries emails, alerts, missed payments | **Must** | Configured: the live route asks for its password | Free |
| 8 | Phone alerts (web push) | Alerts with the site closed | Built in | Real code; needs migration 001000 and a test on real phones | Free, no account |
| 9 | Voice typing | Speak the problem | Built in | Real code; **blocked on the live site** by a setting, fixed on the review branch | Free, no account |
| 10 | Location and camera | Pin an address, arrival proof, photos | Built in | Working; needs the user's permission | Free, no account |
| 11 | Phone number check | Confirms a person's number | **Must** as a routine | Done by a person who calls. No SMS service | Phone calls |
| 12 | Razorpay | Card, UPI, netbanking, checked automatically | Optional | Real code, not configured (webhook answers 503) | 2% + 18% GST per payment |
| 13 | Job emails (Resend API) | Emails about bookings | Optional | Real code, status shown in Admin → Settings | Same Resend account as 4 |
| 14 | Gemini | Help chat; words for Admin insights | Optional | You added a key; press Test in Admin → Settings to confirm | Free tier, or paid by use |
| 15 | Map pictures | Shows the map | Optional | Not configured: maps are hidden | Depends on provider |
| 16 | WhatsApp support link | Opens a normal WhatsApp chat | Optional | Your choice, hidden if empty | Free |
| 17 | WhatsApp Business Platform | Assistant and thank-you message | Optional | Real code, not configured (webhook answers 503). **No message is sent today** | Per template message |
| 18 | SMS sign-in codes | Sign in by phone | Optional | Page exists, no SMS provider, so it tells people to use email | Per SMS |
| 19 | Anthropic AI | Paid AI for WhatsApp and chat | Skip | Not needed. If set, it replaces Gemini in the chat | By use |

Also used, needing nothing from you: a plain Google Maps link for directions (no key), and UPI links and QR codes made
by the app. No analytics, advertising or tracking service is used. Finding an address from a map pin is not built.

---

## 2. Each service in detail

Where it says "add to Vercel": Vercel → your project → Settings → Environment Variables → Add. Tick **Production** only.
Then Deployments → latest → Redeploy.

**Public** names (start with `NEXT_PUBLIC_`) can be seen by everyone. All the others are **server-only secrets**.

### 2.1 Supabase
- **Names:** `NEXT_PUBLIC_SUPABASE_URL` (public), `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public by design; the database rules protect the data), `SUPABASE_SERVICE_ROLE_KEY` (**secret**, bypasses all rules).
- **Where:** <https://supabase.com/dashboard> → your project → Project Settings → API. Personal or business account.
- **Plan:** a free project pauses after a week of low activity and has no automatic backups. Pro ($25/month) keeps 7 daily backups. No plan's backup includes uploaded photos and IDs.
- **Preview scope (do this now):** in Vercel, look at the three names above. If **Preview** is ticked with the live values, untick it, then delete the review branch's old preview deployments. They keep the old values.
- **Test:** a second free project for staging, RELEASE-PLAN part A.
- **If missing:** nothing works.

### 2.2 Vercel
- **Where:** <https://vercel.com> → Settings → Billing. Vercel's rules limit Hobby to non-commercial personal use, so taking payments needs **Pro**. Check which plan you have.
- **Region:** Settings → Functions → Region: choose the one nearest the Supabase region (Mumbai is `bom1`). Pages are slower than they need to be until then.
- **Names:** `NEXT_PUBLIC_APP_URL` (public): your real address, no slash at the end. `CRON_SECRET` (secret): already set.
- **If missing:** the site may be stopped by Vercel for breaking its terms.

### 2.3 Domain
- **Where:** any registrar. For example a `.in` or `.com` name. The owner should be your business.
- **Steps:** Vercel → Settings → Domains → Add → copy the DNS records it shows to your registrar. Then change `NEXT_PUBLIC_APP_URL` in Vercel, and Site URL and Redirect URLs (`https://your-domain/**`) in Supabase → Authentication → URL Configuration.
- **Why it is a must:** you can't put DNS records on `vercel.app`, so you can't send email from it.

### 2.4 Sign-up and password emails
- **Supabase's own sender is not enough:** it sends only to members of your Supabase team, and 2 emails an hour. Customers get nothing.
- **Suggested provider:** Resend, because the app's job emails already use it. Any SMTP provider works for sign-up emails.
- **Steps, in this order:**
  1. <https://resend.com> → create an account → Domains → Add domain. A subdomain such as `mail.your-domain.in` is fine.
  2. Copy the **SPF, DKIM and MX** records to your registrar. Add **DMARC** too: name `_dmarc`, type TXT, value `v=DMARC1; p=none;`. Wait until Resend shows Verified (up to 72 hours).
  3. Resend → API Keys → create one with "Sending access" only.
  4. Supabase → Authentication → Emails → SMTP: host `smtp.resend.com`, port `465`, user `resend`, password = that key, sender `no-reply@` your verified domain, name `Tap & Toggle`. Paste it there only.
  5. Supabase → Authentication → Rate Limits: check the emails per hour. It starts at about 30; raise it before a busy day.
  6. Test with **Confirm email still off**: ask for a password reset with Gmail and Outlook addresses that aren't in your Supabase team. Both must arrive, not in spam.
  7. Only then: Authentication → Providers → Email → **Confirm email** on. Sign up with a new address and check the link works.
  8. If any sign-up email fails, turn Confirm email off again at once and fix the sender.
- **If missing:** nobody can reset a password, and anyone can sign up with someone else's address.

### 2.5 Visit charge by UPI
- **How it works:** the customer pays your UPI ID and enters the transaction number. **That is only a claim.** Staff find the money in the bank and confirm it in Admin → Visit charges. The Pro can't set off before that. A screenshot or a change in the browser can't mark it paid.
- **Where:** your bank's or UPI app's merchant service, in the business name. Not a personal ID if you can avoid it.
- **Set it:** Admin → Settings → Business UPI ID. No environment name. Razorpay IDs ending `@razorpay` are test IDs.
- **Test:** pay a real ₹50 yourself and follow it to confirmed.
- **If missing:** no Pro can set off.

### 2.6 Razorpay (optional: replaces the manual bank check)
- **Account:** yes, at <https://dashboard.razorpay.com/signup>. Individuals and registered businesses can both apply. They ask for PAN, bank account and identity checks, and proof of the business if it is registered. They may also check the terms, privacy and refund pages.
- **Ask them in writing:** "We collect a visit charge from customers and pay part of it to independent workers. Is a standard account right, or do we need Route?" The app uses a standard account and **you pay Pros yourself**. It does not split payments.
- **Names, all secret, no `NEXT_PUBLIC_`:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- **Test mode first, on staging:**
  1. Dashboard, Test mode → Account & Settings → API Keys → Generate. Add to Vercel with **Preview** ticked, staging only.
  2. Webhooks → Add: `https://YOUR_STAGING_ADDRESS/api/webhooks/razorpay`. Make up a long random secret and use the same one in Vercel. Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`, and all `payment.dispute.*`.
  3. Admin → Settings → Integrations → Test. Then pay with `success@razorpay` and `failure@razorpay`. That is the right place for these IDs.
  4. Pay and close the browser at once, refund part of a payment, and check Admin → Payments.
- **Live mode:** only after all of that passes and Razorpay has activated you. New live keys and a new live webhook, **Production** ticked. Pay a small real amount and refund it. The live site ignores test keys.
- **Checked in code:** the server fetches the payment from Razorpay or checks the webhook's signature, and matches order, amount and currency. The browser is never believed.
- **If missing:** customers pay by UPI ID as in 2.5. Nothing breaks.

### 2.7 Gemini (optional)
- **Used in two places:** the website help chat, and a short summary in Admin → Insights. Model: `gemini-3.5-flash-lite` unless `GEMINI_MODEL` says otherwise.
- **Get it:** <https://aistudio.google.com/apikey>. Name: `GEMINI_API_KEY` (**secret**).
- **Cost and privacy:** on the free tier Google may use what is sent to improve its products. On the paid tier it doesn't: $0.30 per million input tokens and $2.50 per million output. Set a budget if you turn on billing.
- **What it sees:** public facts and the question, with phones, emails and booking numbers removed. It can't see bookings, so it can't state a booking or payment status; "my jobs" is answered by our own code. A reply that invents a price or claims something happened is thrown away.
- **Test:** Admin → Settings → Test.
- **To turn it off:** delete the key and redeploy. The chat gives its built-in answers and booking is unaffected.

### 2.8 WhatsApp Business Platform (optional, do it after launch)
- **Not needed for launch.** The free support link (`NEXT_PUBLIC_DISPATCH_WHATSAPP`, public) only needs a business number.
- **Account:** a Meta business portfolio, a phone number for it, and a payment method for template messages. Meta may ask for business verification for higher limits.
- **Steps:**
  1. <https://developers.facebook.com> → My Apps → Create app → "Connect with customers through WhatsApp" → choose your business portfolio.
  2. WhatsApp → API Setup: try with Meta's free test number first. Then add your own number. Copy the **Phone number ID**.
  3. Business Settings → System users → create one → token with `whatsapp_business_messaging` and `whatsapp_business_management`. The token on the setup page expires quickly; don't use it.
  4. App settings → Basic → App secret.
  5. Add to Vercel, all secret: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` (make up a long random text), `WHATSAPP_API_VERSION` (the current one in Meta's changelog, written like `v26.0`).
  6. WhatsApp → Configuration → Webhook: `https://YOUR_DOMAIN/api/webhooks/whatsapp`, the same verify token, subscribe to `messages`.
- **Thank-you message:** yes, it needs an approved template, because it can be sent more than 24 hours after the customer's last message. The text is in DEPLOY step 7. Then set `WHATSAPP_TEMPLATE_SERVICE_THANKS` and `WHATSAPP_TEMPLATE_LANGUAGE`. Meta decides whether it counts as marketing, which costs more.
- **Test:** Admin → Settings → Test, then from your phone HI, STATUS, HUMAN, STOP, and one finished booking.
- **If missing:** nothing is sent, and Admin → Settings says so.

### 2.9 Maps (optional)
- **Names:** `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION`, `NEXT_PUBLIC_MAP_DEFAULT_CENTER` (all public). Limit the key to your domain in the provider's dashboard, because everyone can see it.
- **Provider:** for example MapTiler or Stadia. Read whether their free plan allows business use. OpenStreetMap's own server is run on donations, has no guarantee and can block you.
- **If missing:** maps are hidden. Address, pincode and "use my location" still work.

### 2.10 Built into the phone or browser (no account)
- **Voice typing:** Chrome and Safari turn speech into text, sometimes on Google's or Apple's servers. Where it isn't supported the button is hidden and people type. Test on one Android and one iPhone.
- **Phone alerts:** each person taps Turn on under Alerts. On iPhone they must first add the site to the Home Screen. The app makes its own keys. Without it, alerts still show inside the site.
- **Location and camera:** the browser asks. If refused, people type the address and choose a photo from the gallery.

### 2.11 Phone numbers
- Staff or the society admin **call the number**. The app records that the call was made. This is not a code sent by SMS.
- SMS sign-in is optional: Supabase → Authentication → Providers → Phone, with Twilio or MSG91. Ask the SMS provider whether you need sender and template registration (DLT) in India; not verified here. No Vercel name.

---

## 3. Is the business ready?

**None of the legal or tax points below is confirmed for this business.** They come from search summaries, not the full
legal texts. The "Ask" column says who can tell you whether a rule applies to you.

| Area | What the site has | Gap | Ask |
|---|---|---|---|
| **Who runs it** | Business name and support contact on receipts | Legal name, address and customer care contact are not on the site. The Consumer Protection (E-Commerce) Rules 2020 appear to ask for them. Unverified: whether they cover you | Lawyer |
| **Grievance officer** | Complaints with history, and photos | No name or contact published. If the 2020 rules cover you, they are reported to ask for an answer within 48 hours and a solution within one month; the app doesn't count these. A government press release says **amended rules start on 1 January 2027**, with a copy of the complaint for the customer and a National Consumer Helpline step. Unverified: the exact duties in the gazette | Lawyer |
| **Refund and cancellation** | Free until approval, then staff decide | No separate policy page. It doesn't say when a visit charge is returned or how many days it takes. Razorpay may want one too | You decide, lawyer checks |
| **Terms** | One short page | Nothing on liability, damage, warranty, Pro's status, disputes or which court | Lawyer |
| **Agreement with Pros** | Join form and checks | No contract: share, payout day, behaviour, suspension, tax | Lawyer |
| **Pro checks** | Photo ID, photo match, phone call, society approval | Police check is an option, not a must. You decide | You |
| **Privacy (DPDP)** | A detailed notice | No contact. Deleting an account is by request, done by hand. No fixed time for deleting ID documents. Main duties are reported to start in May 2027. Unverified: that date, and how long to keep IDs and records | Lawyer |
| **GST** | Receipts, not tax invoices; no GST number or tax line | Section 9(5) may make **the platform** pay the GST on services such as plumbing and carpentry. The copy we found is updated only to January 2019 and has an exception for Pros who must register themselves. Unverified: the current text, whether you must register, and which of your services are covered | CA, before the first sale |
| **Tax on Pro payouts** | Payout record with share and reference | The app works out no TDS. For platforms it is reported as 0.1%, with a ₹5 lakh exemption for individuals. Unverified: sources conflict on the limit, and whether it applies to you | CA |
| **Holding Pros' money** | You collect, then pay the Pro's share by hand | Ask if your flow needs a payment aggregator product such as Route | Razorpay and CA |
| **Gig worker fund** | Nothing | The Code on Social Security is reported to ask some platforms for 1–2% of turnover. Unverified: whether you are covered, and from when | CA |
| **Insurance** | Nothing | Damage in a customer's home, injury to a Pro | Insurance adviser |

### Daily work for your team

| What | Where in Admin | How often |
|---|---|---|
| Approve requests, choose a Pro | Jobs | Within 15 minutes (the alert time) |
| Match visit charges with the bank | Visit charges | Several times a day; Pros wait for it |
| Late or failed visits, no-shows | Jobs and Notifications | All day |
| Complaints | Complaints | Same day, aim for within 48 hours |
| Refunds | The job, then Payments | Same day; send the money, then record it with its reference |
| Pay Pros and match totals | Payouts, Reports | Weekly, or the day you promise |
| Suspend an unsafe Pro | Pros, and tell the society | At once; move their open jobs |
| Who did what | Audit | Weekly |

Emergencies: the site tells people to call 112. Decide who answers your support phone, at what hours, and who steps in for an injury or theft.

---

## 4. The checklist

### A. Claude can do and check
- [x] Audit of every service, this document
- [x] Society page now shows the site's real address to invited Pros (it read a setting that didn't exist)
- [ ] Refund and cancellation page, fuller terms, business and grievance details on the site, **as drafts for your lawyer**, once you send the facts in B1
- [ ] 48-hour and one-month reminders on complaints, and a copy of the complaint for the customer
- [ ] GST number and tax lines on receipts, once your CA says what is right
- [ ] Read-only check of the live site after each of your steps
- [ ] Merge, release and smoke test, after every **Must** is done and you say so

### B. You, in this order

| # | Step | Must? | Cost | Section |
|---|---|---|---|---|
| 1 | Write down: legal name, address, support phone and hours, grievance officer's name and email, when a visit charge is refunded and in how many days | **Must** | Free | 3 |
| 2 | Book a CA and a lawyer. Give them section 3. They take longest, so start now | **Must** | Ask them | 3, C |
| 3 | Untick Preview for live Supabase values in Vercel; delete old previews | **Must** | Free | 2.1 |
| 4 | Say yes or no to the seven business rules (below) | **Must** | Free | |
| 5 | Buy the domain and connect it | **Must** | Yearly fee | 2.3 |
| 6 | Vercel Pro, and the region near the database | **Must** | $20/month | 2.2 |
| 7 | Supabase Pro, for daily backups and no pausing | Strongly advised | $25/month | 2.1 |
| 8 | Resend, SMTP, test, then Confirm email | **Must** | Free to start | 2.4 |
| 9 | `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` in Vercel, then redeploy | **Must** | Free | 2 |
| 10 | Real business UPI ID in Admin → Settings | **Must** | Free or small | 2.5 |
| 11 | Staging project and the phone tests (RELEASE-PLAN part A) | **Must** | Free | |
| 12 | Backup, then the release (RELEASE-PLAN parts B and H) | **Must** | Free | |
| 13 | Add societies, check Pros, pay a real ₹50 yourself (parts H and I) | **Must** | ₹50 | |
| 14 | Start with one society and a few Pros for a week | Advised | | |
| 15 | Razorpay. Apply at step 5 if you want it, because approval takes time | Optional | 2% + GST | 2.6 |
| 16 | Maps, Gemini, WhatsApp, SMS | Optional | | 2.7–2.11 |

**The seven rules to say yes or no to:**
1. The first Pro who really arrived keeps their share when a job is taken back.
2. A second Pro's share is paid by the platform (₹30, or ₹50 if urgent), one by one, by finance.
3. A new phone number is checked by a call instead of an SMS code.
4. Free repeat visits don't wait for a rating.
5. The visit charge is digital only, but the repair bill can be paid to the Pro in cash or UPI while Razorpay is off.
6. Finance can waive a visit charge with a reason. The Pro then earns nothing for that visit.
7. Staff can confirm an arrival or close a job without the code, with a reason, when the customer's phone is dead.

### C. Needs someone else's approval

| Who | What for | Must? |
|---|---|---|
| CA | Whether and how GST registration, section 9(5), TDS, invoices and the gig worker fund apply | **Must** (our advice), before the first sale |
| Lawyer | Terms, privacy, refunds, Pro agreement; whether the e-commerce and data rules apply | **Must** (our advice) |
| Resend | Domain shows Verified | **Must** |
| Bank | UPI ID in the business name | **Must**, unless you use Razorpay |
| Razorpay | Account activation, and the answer about Pros' shares | Only for online payment |
| Meta | Template approval, maybe business verification | Only for WhatsApp |
| SMS provider | Whether DLT registration is needed | Only for SMS |
| Insurer | Liability cover | Advised |

---

## 5. Sources

- Vercel: [fair use](https://vercel.com/docs/limits/fair-use-guidelines), [pricing](https://vercel.com/pricing)
- Supabase: [pricing](https://supabase.com/pricing), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [backups](https://supabase.com/docs/guides/platform/backups), [email sending](https://supabase.com/docs/guides/auth/auth-smtp)
- Resend: [pricing](https://resend.com/pricing), [Supabase SMTP](https://resend.com/docs/send-with-supabase-smtp), [DMARC](https://resend.com/docs/dashboard/domains/dmarc)
- Razorpay: [documents](https://razorpay.com/docs/payments/business-types-kyc-documents/), [activation](https://razorpay.com/blog/razorpay-merchant-activation-checklist/), [charges](https://razorpay.com/blog/razorpay-payment-gateway-pricing-explained/), [webhooks](https://razorpay.com/docs/webhooks), [Route](https://razorpay.com/docs/payments/route/linked-account/)
- Gemini: [model and price](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite), [billing](https://ai.google.dev/gemini-api/docs/billing)
- WhatsApp: [get started](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started), [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- Maps: [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/)
- E-commerce rules: [2020 text](https://consumeraffairs.gov.in/public/upload/files/E%20commerce%20rules_1732703966.pdf), [2026 changes, PIB](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2308759&reg=48&lang=2)
- GST on platforms: [GST Council notification](https://gstcouncil.gov.in/sites/default/files/2024-02/17-eco_notification-cgst.pdf)
- Data protection: [DPDP Rules 2025, PIB](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)
- Gig workers: [PIB](https://pib.gov.in/PressReleasePage.aspx?PRID=2200767), [Code text](https://www.indiacode.nic.in/bitstream/123456789/16823/1/aA2020-36.pdf)
