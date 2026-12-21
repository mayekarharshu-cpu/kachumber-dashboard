# Kachumber dashboard — Shopify + Unitee sync

This version adds Unitee (printing, shipping, tickets, wallet) next to the existing
Shopify order sync, and shows profit, fulfilment, delays and open tickets on one page.

## What gets synced

| From | What | How |
|---|---|---|
| Shopify | Every order changed since the last run: totals, refunds, cancellations, payment/fulfilment status | Admin GraphQL, 100 per page, resumes from the last `updated_at` |
| Unitee orders | Stage (not shipped / in transit / NDR / lost / delivered / RTO / returned / cancelled / no status), AWB, courier, last scan, delay reason, Unitee's price | The same endpoints the unitee.in web app uses |
| Unitee tickets | Category, status, what was asked for, linked order | Same |
| Unitee wallet | Every charge: order charges, exchange charges, RTO fees, return fees, credit notes, cancellations | Unitee's Firestore, read in time order from the last saved point |

**No customer names, phones, emails or addresses are stored.** Unitee returns them; the sync drops them.

Unitee order IDs are Shopify order IDs, so the two are joined exactly. Exchange /
replacement shipments (`EXC_…`, `REP_…`) are shown but not counted as new orders; their
costs are booked on the original order.

## Important: Unitee has no official API

Unitee doesn't publish an API. This signs in as the Kachumber Unitee account
(email + password, server-side only) and calls the same endpoints the unitee.in site
calls. It only reads. If Unitee changes their site, the Unitee part of the sync can
stop working until updated; the dashboard keeps showing the last synced data and the
error appears under **Sync status**. Asking Unitee for official API access or webhooks
is worth doing.

## Setup (Vercel)

1. Merge these files into the GitHub repo (they include the starter's `tsconfig.json`,
   `next.config.mjs`, `app/layout.tsx` and a fixed `.gitignore`).
2. Add environment variables in Vercel → Settings → Environment Variables:
   - `UNITEE_EMAIL`, `UNITEE_PASSWORD` — the Unitee login (ideally a dedicated staff login if Unitee offers one)
   - `CRON_SECRET` — any long random string
   - existing: `SHOPIFY_*`, `DATABASE_URL`, `DASHBOARD_PASSWORD`, `SESSION_SECRET`
3. Deploy. Open `/api/health` to check everything shows `true`.
4. Sign in and click **Sync Shopify + Unitee**. The first time it backfills ~12k Unitee
   orders and ~7k wallet entries; the button keeps going by itself (a few rounds of ~50s).
5. New tables and views are created automatically on first load.

### Automatic sync

`vercel.json` runs `/api/cron/sync` once a day (03:00 IST), which is the most the
Vercel Hobby plan allows. On Vercel Pro, change the schedule to `"0 * * * *"` for hourly.
The **Sync** button works any time.

### Shopify scope

With only `read_orders`, Shopify returns the last 60 days of orders. Older orders still
appear from Unitee's data (using Unitee's copy of the order total). Add `read_all_orders`
to the app if full Shopify history is wanted.

## How profit is calculated

Per order, shown once the order is **settled** (delivered, RTO, returned or cancelled):

- **Revenue** = order total − refunds, if delivered or prepaid. COD orders that came back
  (RTO) and cancelled orders earn 0.
- **Unitee cost** = what Unitee took from the wallet for that order (print + shipping, plus
  exchange orders). Until the wallet history has synced, Unitee's order price is used
  instead (marked `*`); on real data the two matched for every order checked.
- **Fees** = RTO fees and return / exchange-return fees.
- **Credits** = credit notes and cancellation refunds Unitee put back in the wallet.
- **Profit** = revenue − Unitee cost − fees + credits.

Not included: payment-gateway fees, ad spend, COD remittance fees, and wallet entries
Unitee didn't tie to an order (debit notes, neck-label charges, manual credits, reversals).
Those are listed separately on the dashboard to check by hand.

## Delayed orders

An order is flagged when any of these is true:
- Unitee lists it under **Delayed Orders** (reason shown, e.g. "pincode unserviceable")
- not shipped 3+ days after ordering
- in transit 8+ days after shipping
- in Shopify, unfulfilled, and not confirmed in Unitee after 2 days
- the courier marked it **lost**

NDR orders are listed with them under **Needs attention**.

Stages follow Unitee's own tabs: an order with an AWB but no courier scan yet is
**not shipped** (Unitee's "pending"). An order with no courier status that Unitee no
longer lists as pending (mostly old 2025 orders) is **no status**: it is counted
under Orders but not as live, delayed or profit.

"All time" includes Unitee's older Feb–Jul 2025 orders, which Unitee's own
dashboard totals leave out, so all-time delivered/RTO counts are higher than Unitee's.

## Files

- `lib/unitee.ts` — Unitee sign-in (token refresh), orders, tickets, wallet sync
- `lib/unitee-map.ts` — turns Unitee records into rows (drops personal data)
- `lib/shopify.ts` — Shopify order sync (paged, incremental)
- `lib/sync.ts` — runs all steps within one time budget
- `lib/db.ts` — tables, the `order_overview` / `order_profit` views
- `app/api/sync`, `app/api/cron/sync` — manual and scheduled sync
- `app/page.tsx` — the dashboard
