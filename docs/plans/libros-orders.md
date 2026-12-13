# Libros · purchase and refund rehearsal

Keep new sales closed. This build is for local review. No production keys, SQL, charges, refunds, mail, scheduling, outreach or publication are authorized. Treat command output, receipts, order references and links as private. Use separate stores and credentials for test and live. Never attach a screenshot with bearer links to an issue.

## Decisions to check with the owner

- A single paid Checkout session is an order. A second copy of the same pack is a separate purchase. The current library is the union of the eligible orders on the link. A purchase email cannot open another order made later. Restore and adult sign-in issue a link for the independently verified orders at that address. If one order is unavailable, identify the partial recovery and invite a fresh sign-in once resolved. Never include the unverified ID. If everything fails, issue no link. A billing-only email explains that book access is paused.
- Honor the published 14-day promise. Use the time the adult first requested help, even if processing takes longer. Escalate borderline dates or conflicting evidence. A late request can still be honored manually. A verified provider refund always counts, even if outside the window.
- A partial refund keeps access to the single item. Revoke when successful refunds total the full captured payment. Do not revoke on a failed request. Hold a disputed payment while it is investigated. Cancellation at period end leaves access during the paid period. Canceling is separate from refunding. A current membership invoice refunded in full stops access for that invoice. A new full-price paid renewal can restore access. The test pilot accepts only one USD payment matching the original list price for each renewal. An approved checkout discount applies to the initial invoice only. A zero-dollar, split, credited, discounted or tax-adjusted renewal requires manual review. It cannot erase a prior refund or grant access. Check a refund and the next renewal separately to avoid billing a family again by mistake.
- Public readers, material already saved and previously printed copies cannot be recalled. Enforce revocation on the server for new print requests and refresh the normal reader interface. No claim of protection for public static files.
- A delivery receipt means the mail provider accepted a request. It does not prove inbox delivery. After an uncertain outcome beyond the provider's duplicate protection window, resolve against the provider log before resending. Never resend to an alternate address on the strength of a public request.
- Limit the pilot to USD and one product per order. Record the original subtotal, discount, tax and total. Do not assume a tax rate or enable tax collection or promotional codes without review. Confirm the approved offer, applicable registrations, receipt language, refund window and any discount rules before opening sales.

## Adult billing and shared devices

A book link lets the holder read and print the purchased material. Managing a plan also requires an email sign-in. Sign in with the address used for that purchase, then choose **Go to My purchases** in the same tab. The billing credential is valid for 15 minutes and must match the selected order. A print link and a saved reading session cannot manage payment details on their own. A paused plan can still be canceled. If the plan is missing, verify the address and ask support to check the billing record.

Signing in replaces this browser's saved library with the current orders for that adult. On a shared device use **Forget my purchases on this device** after reviewing. It clears book links, sign-in and the tab's billing credential. It leaves reading progress and certificate names on that browser. Keep names blank on shared devices. Close open printouts, portal tabs and downloaded material separately. This does not revoke emailed links or sessions on another device. Before live use, review the provider's customer-level portal for shared accounts and verify how to revoke lost or shared credentials.

## Support rehearsal

1. Match the purchase with the original receipt in the authorized payment account. Check environment, product, adult address, amount, currency, payment, whether this is a renewal, any existing refund or dispute, and the timestamps. If there is more than one matching order, stop and resolve which order was requested. Do not ask for card numbers or a child profile.
2. For delivery issues, first use the buyer's recovery form. If mail failed, check the delivery record and the provider's activity. Confirm no previous acceptance before reissuing. Keep a record of who authorized a reissue and why.
3. For a refund, review the exact remaining amount against the original payment. Confirm whether cancellation is also requested. A refund does not stop future subscription billing. Obtain Sean's approval before any money movement or subscription change. If a provider request times out, check the existing request before taking another action.
4. Follow the provider's status through completion or failure. Verify the original link, a clean-device recovery, the other purchases and the next renewal state. Do not tell the adult a refund reached the bank on the basis of an accepted API request. Resolve any disagreement between billing and access before reopening sales.

## References

Use [Stripe refund status and events](https://docs.stripe.com/refunds), [webhook ordering and retries](https://docs.stripe.com/webhooks), [invoice payments](https://docs.stripe.com/api/invoice-payment/list) and [Resend duplicate protection](https://resend.com/docs/dashboard/emails/idempotency-keys) when rehearsing integration.

## Why this design

The design review included Codex, Claude Max, Gemini and Grok. A single family/product row cannot distinguish a repurchase from a replay. A signed product list also survives a refund. The order ledger uses a unique Checkout session plus an immutable internal order ID. Each new link identifies the exact orders and excludes raw checkout IDs. Earlier links require a separately verified import, a matching email, product, subscription where applicable and an order date no later than issuance. They cannot disambiguate older duplicate orders as precisely. Do not cut over with gaps in that reconciliation.

The database transaction records the checkout and pending mail before contacting the mail service. A worker claims an order with a two-minute lease. A provider acknowledgment ends normal sending permanently. A concurrent callback gives an active worker a brief chance to finish. An unacknowledged lease returns a retryable error. The same generation always uses the same delivery key. Changed payloads or unresolved attempts aged 23 hours enter manual review. If the delivery reply is lost after acceptance, the receipt and provider log must be reconciled. Exactly-once delivery across two independent services cannot be guaranteed. Do not schedule this worker until the operator, monitoring and recovery process have been approved.

Payment notifications trigger a read of the current intent or subscription and its latest invoice. The ledger keeps state transitions and omits raw customer events. An earlier refund that arrived before checkout is checked again at settlement. A previously successful refund can only be reversed when a fresh lookup confirms that exact refund ID failed. An absent or mismatched record blocks access.

One paid invoice payment per billing period is supported. Each verified invoice keeps its creation time and payment. Only a strictly later invoice can replace it. If the provider returns two invoices created in the same second, pause and reconcile the dates manually. A refund on an older invoice does not cancel a new paid renewal. Cancellation permanently ends access for that subscription ID while the ledger continues tracking money returned. Split tenders, unusual credits and offline payments need separate reconciliation.

One objection was whether a saved purchase should open during a Stripe outage. This version keeps the link and withholds unverified grants during an outage. Verified siblings remain usable. Rechecking costs provider calls and adds latency. Measure actual rate limits before scaling up. No automatic refund or live billing change is exposed through the website.

## Isolated setup and gates

- Review the additive SQL in `supabase/migrations/20261213_libros_orders.sql` before any authorized application. It introduces a private schema and a service-role-only JSON function. It never reads or modifies family or child tables. The tests apply it in disposable containers. Keep the service role server-side. No production migration or credential access is part of this work.
- Test settings require `LIBROS_COMMERCE=test`, a test Stripe key, separate sandbox storage (`LIBROS_TEST_SUPABASE_URL`, `LIBROS_TEST_SUPABASE_SERVICE_ROLE_KEY`), a trusted `SITE_URL`, a private `ACCESS_TOKEN_SECRET`, and the signed webhook secret. New checkout additionally requires `LIBROS_CHECKOUT=test` and working mail settings. The ordinary database URL and service key cannot be reused. Real delivery outside the local doubles requires a separately approved mailbox, `LIBROS_TEST_MAIL=true` and exactly one `LIBROS_TEST_RECIPIENT`. The checkout preselects that address. Marketing list changes are limited to local simulations. Never use a live mailing list or customer addresses for the sandbox. Live Stripe keys and Vercel production are blocked. Changing the commerce gate is a code review and approval decision.
- Promotion entry is off by default. `LIBROS_TEST_PROMOS=true` permits provider-approved test codes at checkout. The session records the offer flag, USD subtotal and product. Discounts on a previously authorized session remain recoverable after closing the offer. Validate provider-side product and redemption restrictions separately. There is no automatic tax switch.
- Subscribe a dedicated signed endpoint to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`, `invoice.paid`, `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created` and `charge.dispute.closed`. Do not run the legacy provisioner. Rehearse API version 2025-03-31.basil and [signature handling](https://docs.stripe.com/webhooks/signature) on the target platform. Preserve the original bytes for verification before parsing. Local tests cover both an incoming stream and a restored Vercel-style stream with the original request already ended. An object alone must fail verification.
- The worker examines up to 25 due records, rotating older attempts. Retry under operator supervision and investigate any unresolved count. Public recovery and sign-in each allow up to three requests per normalized address per ten minutes. Provider and network abuse controls, retention and backup policies still require operational review.

## Recovery after a refund timeout

The operator confirms one exact request time, payment and remaining amount. The database claims the payment before contacting Stripe. It also records an identifier for that payment, amount and prior refund history. Concurrent requests and a changed balance cannot bypass an unresolved attempt. Each new invoice has its own payment.

Use `status` after a timeout. It checks the provider metadata against the original request, payment and amount. If the result says `check_provider`, stop. Look up the payment, request and provider log before an authorized manual resolution. Never change the amount, metadata or timestamp to bypass the check. A missing refund object leaves the claim blocked. Only obtain a new preview for the same payment after every earlier operator attempt is explicitly confirmed failed or canceled. A successful operator refund covers the full remaining balance. Escalate any later adjustment to that payment for manual review. Do not reopen a canceled subscription.

When reconciling access, count each refund ID once. Only successful refunds reduce access. A pending or action-required amount may explain a charge balance while processing. Failed and canceled attempts never explain returned money. If the charge and itemized records conflict, pause verification for that order and retry. Other verified purchases remain available.

A change of the configured price before an older checkout settles can require a verified historical import. Review that buyer's historical offer and address before using it. Invoices from manual charges, plan changes, split payments and unusual credit adjustments require individual reconciliation. Do not enable plan switching for this pilot.

## Private operator interface

`node site/scripts/orders.js` reads a single JSON object on standard input. Never put buyer credentials in command arguments. In an approved disposable environment use the following actions. The browser cannot call this script. Use an internal order UUID from the receipt for `id`. Commit neither inputs nor provider results.

| Action | Input in addition to action | Effect |
|---|---|---|
| status | id | Reconcile the order, current payment refund cents, delivery attempts and generation. Inspect all operator refund attempts for unresolved results. |
| preview | id, requested | Check a refund without issuing it. Use the adult's original request time as integer UTC epoch seconds. Review currency, remaining cents, charge time, membership and confirmation reference. |
| refund | id, requested, reference, confirm | Requires `LIBROS_TEST_REFUNDS=true` and an unchanged, in-window preview. Uses a payment-specific idempotency key. Does not cancel renewal. |
| retry | confirm | Try pending purchase deliveries after rechecking access. No marketing mail. |
| reissue | id, generation, checkedPriorDelivery, confirm | Only after manual reconciliation. Require `checkedPriorDelivery=true` and the current generation. Preserve prior history. |
| import | session, verifiedSource, confirm | Require a verified historical Checkout session ID and `verifiedSource=true`. Do not treat a shared Stripe account or matching product name as verification. Suppress initial email. |

For every action listing `confirm`, its value must be `test-only`. An error after a provider call may mean the change already occurred. Check the provider before repeating it. Use the normal signed callback and a new status check after any pending result. Do not assume a canceled historical subscription without a recorded payment can be refunded by this helper. Escalate such cases for invoice-level review.

## Release hold and recovery

Run `npm run test:orders` in the isolated checkout. The suite uses fresh temporary PostgreSQL and PostgREST with simulated provider responses. It cannot establish that the external provider, account, emails, browser deployment, billing portal or platform webhook settings work. Verify the actual test environment and buyer reconciliation before proposing release. Prevent mixed old/new workers at cutover. If anything disagrees, close new checkouts, preserve orders, leases, event evidence and receipts, and keep refund-aware verification in place. Rolling back to the old signature-only checker would revive refunded links. Reconcile any payments accepted during the incident before reopening.
