# Kachumber Shopify connection — setup

## Important scope
This starter is intended for a **single store in your own Shopify organization** (`bcvcn0-x5.myshopify.com`). It uses Shopify's **client credentials grant** and automatically refreshes the stored offline access token when it is near expiry. This is not a public-distribution app.

Official Shopify guidance: https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens

## Before deploying
1. In Shopify Dev Dashboard, open the Kachumber Dashboard app.
2. In the app version's API access scopes, keep only what the first dashboard needs:
   `read_orders`
   (The exchange and returns portal needs two more: see `README_RETURNS.md`.)
   Add `read_products` / `read_fulfillments` later only if those features are implemented.
3. Release the version and install the app on the Kachumber store using the Dev Dashboard install flow.
4. Confirm the app is installed on `bcvcn0-x5.myshopify.com`.

## Vercel environment variables
Add these to Production (and Preview if desired):
- `SHOPIFY_API_KEY`: Shopify app Client ID
- `SHOPIFY_API_SECRET`: Shopify app Client Secret (secret)
- `SHOPIFY_STORE_DOMAIN`: `bcvcn0-x5.myshopify.com`
- `SHOPIFY_API_VERSION`: `2026-10`
- `DATABASE_URL`: supplied by the connected Neon integration
- `DASHBOARD_PASSWORD`: create a strong, unique dashboard password
- `SESSION_SECRET`: create a random secret of at least 32 characters

Never put secrets in GitHub, browser code, screenshots, or chat. Do not paste the client secret or database URL into this README.

## Deploy
1. Replace the contents of the app folder in the GitHub project root directory with these files (preserve `README.md` if preferred).
2. Commit the changes.
3. Vercel should redeploy automatically. If not, use Deployments → Redeploy.
4. Open the production domain. It should redirect to `/login`.
5. Sign in with `DASHBOARD_PASSWORD`.
6. Click **Sync Shopify + Unitee**. See README_UNITEE_SYNC.md for the Unitee setup.

## Security and limitations
- The dashboard is password-protected; use a strong password and keep the session secret private.
- Shopify credentials and tokens are server-side only.
- This first pass is read-only and imports order number, created date, financial/fulfilment statuses, totals, gateways and tags. It does not import customer names, phone numbers, addresses or line items.
- Manual sync only. Webhooks and scheduled background sync are a later step.
- RTO status is not inferred from COD/pending status; it needs carrier/fulfilment data or manual classification.
- If Shopify returns an authorization error, verify the app is installed and `read_orders` is approved for the current version.
- If the store is not in the same Shopify organization as the app, this grant is not appropriate; use the standalone authorization-code flow instead.
