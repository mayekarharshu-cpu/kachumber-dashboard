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

The dashboard stays at most ~30 minutes behind Unitee:

- **Every 30 minutes**: the GitHub Actions workflow `.github/workflows/sync.yml` calls
  `/api/cron/sync`. It needs one repository secret: GitHub → Settings → Secrets and
  variables → Actions → New repository secret → `CRON_SECRET`, with the same value as in
  Vercel. Until it is set, the workflow does nothing. If a sync fails, GitHub emails the
  repo owner. GitHub pauses scheduled workflows in a public repo after 60 days with no
  commits; re-enable it under Actions → Dashboard sync if that happens.
- **When the dashboard is opened**: if the last sync is over 10 minutes old, it syncs by itself.
- **Daily backup**: `vercel.json` also runs it at 03:00 IST (the Vercel Hobby limit).
- The **Sync** button works any time.

To stay light on Unitee, a normal sync reads only live orders (not shipped, in transit,
NDR, delayed), tickets and new wallet entries: about 10 requests. The full re-read of
every order runs once a day (spread over a few syncs). Orders stuck in a live stage are
re-read at most every 6 hours. Only one sync runs at a time.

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
- `../.github/workflows/sync.yml` — 30-minute timer (repo root)
- `app/page.tsx` — the dashboard

## Dashboard pages

| Page | What it shows | Search and filters |
| --- | --- | --- |
| Overview `/` | Headline numbers, order status ring, fulfilment, pending actions | Date range. Every status row and action opens the matching filtered Orders list. |
| Orders `/orders` | Every order with its Unitee stage, cost and profit | Order number, AWB or Unitee ID; stage (incl. delayed, unfulfilled, shipped); COD/prepaid; date; sort (incl. lowest profit) |
| Operations `/operations` | Delayed, NDR and lost orders, oldest first | Search (incl. courier hub); problem type; payment; date; click a "Why" reason to filter by it |
| Products `/products` | Best seller, best seller with the highest / lowest margin, most returned; every product per piece (price, blank, print, making cost, shipping & returns, profit, margin) or in totals | Product name or SKU; sort (most sold, revenue, profit, margin high/low, most returned); COD/prepaid; date |
| Tickets `/tickets` | Unitee tickets (open by default) and a per-category summary | Ticket ID, order number or text; status; category; date |
| Finance `/finance` | Profit cards, COD vs prepaid profit, Unitee wallet entries | Date range; wallet entry type; search entry text or order |
| Sync status `/sync` | Last run of each sync step, recent errors, how syncing works | — |

Lists show 50 rows per page. Filters live in the address bar, so a filtered view can be bookmarked or shared with someone who is logged in.

### Product numbers

- **What a product is**: one Shopify product with all its sizes and variants, named exactly as in the store. Unitee copies Shopify's line-item name onto each order item ("WHITE BRAT OVERSIZED TEE - M"); the variant after the last " - " is dropped. Unitee's own `productName` is the blank garment ("Black Oversized T-shirt"), so it is never used for names. Items are grouped by the Shopify product ID Unitee stores with each design; an item without it joins the product that has the same SKU or the same name.
- **Where a name comes from**, first match wins: Unitee's copy of the store title; the Shopify order's own line (same order and SKU, or the order's only line); any Shopify line with that SKU; Unitee's artwork name. The Shopify sync saves each order's lines (title, SKU, quantity), so orders saved before Unitee's item names were read still get the store's name. With only `read_orders`, Shopify lines cover the last 60 days; older orders borrow the name from newer ones with the same SKU. A product with no name anywhere shows as "Unitee SKU …".
- **Re-reads after an update**: when the sync starts reading new fields, Shopify's last 60 days and every Unitee order are read again once. A Unitee pass that an older version had started is restarted, so the new fields arrive in one pass.
- **Per piece** (the default view): store selling price; Unitee's blank and print price; Unitee's making cost per piece (blank + print + neck label/packaging); shipping & returns per piece (everything else Unitee charged: shipping, RTO/return fees, minus credit notes, spread over settled pieces); money collected per settled piece (COD orders that come back bring in ₹0); profit per piece and margin.
- **Totals view**: units, orders, revenue, Unitee cost, profit, margin and RTO + return rate.
- **One product** (`/products/item`, click a product name or pick it from the list): pieces sold and in how many orders, revenue, profit, margin and RTO rate; one piece's price, blank, print, making cost, shipping & returns and profit; where the pieces are now (delivered, in transit, RTO…); sales by size; by month; and every order with that product. Filter by date and COD/prepaid.
- Each order's real revenue (as on the Finance page) is split between its products by selling price, and its real Unitee cost by Unitee's per-item cost. So the products always add up to the Finance totals. Margin needs 3+ settled pieces; "best sellers" are the 10 products with the most units sold in the period.
- Unitee only started sending these per-item fields to the dashboard with this version. The first sync after it is deployed re-reads every Unitee order once (about 70 requests spread over a few runs), so older orders get them too.

## Downloading data (for Excel or ChatGPT)

Orders and Products have a **Download CSV** link. It downloads exactly what the page shows with its current filters (all pages, not just the first 50 rows). The files hold order numbers, stages, amounts and product names: no customer names, phones or addresses (the dashboard never stores those). The dashboard itself stays private: there is no public link to the data.

## Pickup pending

`/pickup` lists exactly the orders on Unitee's pending list (no courier pickup yet), from every date unless a date is picked: Shopify order number (links to the order in Shopify), Unitee order ID (the long number Unitee shows, also Shopify's own order ID), order date and age, payment, value, products, AWB, courier, Unitee's pickup deadline (late ones flagged) and the reason. Chips filter by deadline passed / due today / no courier yet, and there is a CSV download.

Orders Unitee still marks "Pickup Pending" but has taken off its pending list (frozen for weeks, deadline long gone) are not in that list: they show as "No status" elsewhere and under **Dropped from Unitee's list** on this page, for tickets or cancelling.

A pending order counts as delayed once Unitee's pickup deadline passes or after 3 days; its reason reads "Pickup deadline passed", "Waiting for courier pickup" (AWB assigned) or "Not shipped yet".

## Server region

`vercel.json` runs the server code in Singapore (`sin1`), next to the Neon database (`aws ap-southeast-1`). From Washington (`iad1`) every database round trip took ~225 ms, which made pages slow and made syncs run out of time before rebuilding the figures. If the database ever moves, change `regions` to the Vercel region closest to it.

## Preview links share the live database

A pull request's Vercel preview link uses the same environment variables as the live site, so it may point at the live database. A preview never upgrades the database (it shows a database error instead when the pull request needs an upgrade): only the live site does that, right after the merge. Otherwise the live site's older code would stop working.

## Speed

- Pages read saved copies of the order and product tables (`order_facts`, `product_lines`), rebuilt after every sync, instead of recomputing the join of all ~14k orders on every page view.
- A fresh server start checks the database version with one query instead of ~30.
- Opening the dashboard only starts a sync when the 30-minute timer has fallen behind (data over 45 min old).
- **Server region**: Vercel runs the server code in Washington, USA (`iad1`) unless told otherwise. The *Sync status* page shows where the server and the database are and how long one database round trip takes. If they're in different places, set Vercel → Project → Settings → Functions → **Function Region** to the region closest to the database (e.g. Mumbai `bom1` for Neon `ap-south-1`, Singapore `sin1` for `ap-southeast-1`), then redeploy.
