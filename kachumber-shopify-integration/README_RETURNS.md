# Exchange & returns portal

Customers use it at `https://www.kachumber.in/apps/returns`. The team works from **Returns** in the dashboard.
It is a separate page served through Shopify's app proxy. The theme and checkout are not changed.

## Turn it on (once)

Uses the same Shopify app as the dashboard. No new Vercel variables are needed.

1. Shopify Dev Dashboard > Apps > the dashboard's app > Versions > **Create a version**.
2. Scopes: keep `read_orders`, add `read_products` and `write_app_proxy`.
3. App proxy: prefix `apps`, subpath `returns`, proxy URL
   `https://kachumber-dashboard-vgme.vercel.app/apps/returns`
4. **Release** the version. Open the app from the Shopify admin and approve the new permissions if asked.
5. App > Settings > Access requests > **Protected customer data**: request access for order returns, including
   name, email, phone and address. They are used to check the customer and show the pickup address.
6. Open **Returns** in the dashboard. A yellow notice names anything still missing.
7. Open `/apps/returns` on the store and look up a real, recently delivered order.
8. When it works, add a link to it in the store's menu or footer, if you want one.

If the store already had a proxy for this app, check the path in Shopify admin > Settings > Apps.

## Rules

Set at the bottom of the Returns page. Starting values: requests open for 48 hours after delivery, ₹120 per
exchanged item, store credit less ₹120 (prepaid) or ₹220 (COD) per item. Damaged or wrong items are free.
Exchanges are for the same product at the same price. Keep the store's refund policy the same as these.

## Each request

To review > Approved > Pickup arranged > Picked up > Received > Completed (or Rejected).
Customers see each step, and any message written with it, when they look up their order.

These stay manual, so the portal never moves money or places an order by itself:

- **Exchange charge:** create a Razorpay payment link, paste it in, then mark the charge paid.
- **Pickup:** book the courier, then enter the date and details.
- **Store credit:** issue it in Shopify, then enter the amount and reference.
- **Replacement:** place the order, then enter its number.

The portal does not send emails or WhatsApp messages.

## Security

- Every request must carry Shopify's signature, for this store, less than 90 seconds old.
- Customers need the order number and the email or phone on that order. Wrong tries are limited to 5 in
  15 minutes per order and per contact. A lookup lasts 30 minutes.
- Prices, sizes, stock and charges are read from Shopify and the rules, never from the customer's page.
- Email, phone and address are never saved. The team page reads them from Shopify when it is opened.
- Photos are visible only to signed-in team members, and are deleted 90 days after a request closes.
