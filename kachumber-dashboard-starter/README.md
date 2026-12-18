# Kachumber Operations Dashboard

Next.js starter for a private, read-only Shopify operations dashboard.

## Deploy
1. Import this repository into Vercel.
2. Framework preset: Next.js. Build command: `next build` (default).
3. Deploy. This initial version is only a UI foundation and health endpoint; it does not yet authenticate to Shopify or display live orders.

## Environment variables
Copy `.env.example` values into Vercel Project Settings → Environment Variables. Do not commit real secrets.
- `SHOPIFY_API_KEY`
- `SHOPIFY_API_SECRET`
- `SHOPIFY_SCOPES`
- `SHOPIFY_STORE_DOMAIN`
- `APP_URL`
- `DATABASE_URL` (needed for securely persisting OAuth tokens and webhook/order data)

## Shopify
Do not publish the Shopify app version with guessed URLs. After deployment, configure the actual deployment URL and exact OAuth callback URL once the OAuth implementation is added and tested.

## Security
Never put Shopify client secrets or access tokens in browser code, screenshots, GitHub commits, or chat. Keep the repository private.
