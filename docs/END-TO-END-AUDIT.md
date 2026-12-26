# End-to-end audit, 26 December 2026

Branch `audit/end-to-end`. Not pushed, merged or deployed.

**Local** = a real browser, a real local Supabase (database, sign-in, files) and the built app.
**Stand-in** = the same, but an outside company was replaced by a fake.
**Live** = the public site, opened without signing in. Nothing was changed there.
**Staging** = none exists, so nothing was checked on staging.

## Flows

| Flow | Result | Where |
|---|---|---|
| Home page, rate card, problem and price filled in | Works | Local; the live home page and its rate card links load |
| App Tour: first visit, not again, replay | **Did not exist. Built** | Local |
| Custom request; description, photo, flat and building required | Works | Local |
| Booking ID, free times, two people wanting one time, time free again after cancelling | Works | Local |
| Back, Forward, reload, double tap, lost connection | **Was broken. Fixed** | Local |
| Our team approves or rejects; nobody can pick a Pro; only a society-approved Pro is chosen | Works | Local |
| Visit charge ₹50 / ₹150, amount from the server | Works | Local |
| Direct UPI: sent, not found, confirmed, confirmed twice, used number, someone else's booking | Works | Local. No real money |
| The Pro can't set off before payment is confirmed | Works | Local |
| Arrival code, wrong codes, lock after five | Works | Local |
| Estimate approved by the customer only | Works | Local |
| Finished photos and completion code, expiry and limit | Works | Local |
| Rating, reason at 3 stars or less, rating before the next payment, free revisit exempt | Works | Local |
| Cancelling: free before approval; refused at all 7 stages after | Works | Local |
| Refund due and refunded | Works | Local; gateway refund with a stand-in |
| Society admin: own society only, adds and approves Pros | Works | Local |
| Platform admin: queues, search, filters, dates, each role's limits | Works | Local |
| Pro: only own jobs, old page after a cancellation, earnings, history | Works; **old page now updates itself** | Local |
| Nine alerts in the app: right people, once each | Works | Local |
| Phone alerts, also with the site closed | Works | Stand-in. **No real phone** |
| Email when an alert was missed, daily limit, retries | Works | Stand-in. **No real email** |
| Razorpay: signature, amount, wrong order, repeats, disputes, refunds | Works | Stand-in. **Never run with Razorpay** |
| WhatsApp messages and AI answers | Works | Stand-in. **Never run with Meta or a real AI key** |
| Without any provider key | Says "not configured" and never "sent" | Local |
| Sign-in walls, security headers, cron refuses strangers | Works | Local and live |

## Found and fixed

| Problem | Effect | Severity |
|---|---|---|
| A lost connection replaced the page with an error screen, on nearly every button | The customer didn't know whether the request or payment was sent | High |
| The phone's Back button left the booking form | Looks like the booking is lost | Medium |
| Opened from the rate card, the form got a new key when the page refreshed itself | Photos no longer matched and the request could be refused | Medium |
| App Tour missing | Expected, never built | Medium |
| "Society Admin Login" was not in the header on a computer or tablet | Hard to find | Low |
| After a refusal the Pro kept seeing an out-of-date page | Up to 30 seconds of old details | Low |
| One permission test waited a fixed 0.4 seconds | Could fail on a slow machine | Test only |

`scripts/e2e/journey.mjs` covers these. `screens.mjs` now also checks a tablet and the axe WCAG 2.1 AA rules.

## Security

No critical or high problem found in the code. Row-level security is on for every table, no function runs without a fixed search path, visitors can write to no table, no secret is in the repository's history, and no package has a known advisory.

| Open | Severity |
|---|---|
| Email addresses aren't confirmed at sign-up until this is switched on in Supabase | High before the public launch |
| Phone numbers are never proved. The society admin's call is the check for Pros; nothing checks a customer's | Medium |
| No CAPTCHA on sign-up. There are rate limits | Medium |
| The live demo sign-in is still on, behind a private link | Medium. Switch it off before the first customer |
| Scripts written into the page are allowed by the content policy | Low |

## Depends on a person

Approving requests, finding each UPI payment in the bank, sending refunds, deciding cancellations, paying Pros, answering messages, and the society's checks and approval. No Pro is told and nothing is dispatched until somebody approves.

## Not finished

- WhatsApp and online payment need your accounts and keys.
- No map: Pros are matched by pincode.
- Whether the live timer runs has not been confirmed.

## Tests

| | Passed |
|---|---|
| Types, lint, build | Pass |
| Unit | 61 of 61 |
| Database and security rules | 20 of 20 files |
| Many people at once | 35 of 35 |
| Browser, 10 suites | 389 of 389 |
| Pages opened (phone, tablet, computer) | 270, none broken |
| Upgrade from the live structure | Existing data unchanged |

Not tried: a screen reader, Safari or Firefox, many users at once on the live hosting.
