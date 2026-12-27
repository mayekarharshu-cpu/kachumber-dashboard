import { query, ensureSchema, upsertMany, getState, setState } from "./db";

type ShopifyOrder = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  currentTotalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  totalPriceSet?: { shopMoney: { amount: string } };
  totalRefundedSet?: { shopMoney: { amount: string } };
  paymentGatewayNames: string[];
  tags: string[];
  lineItems?: { nodes: { title: string | null; sku: string | null; quantity: number | null }[] };
};

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export async function getShopifyToken() {
  await ensureSchema();
  const shop = required("SHOPIFY_STORE_DOMAIN");
  const cached = await query<{access_token:string; expires_at:Date}>(
    "SELECT access_token, expires_at FROM shopify_tokens WHERE shop_domain = $1",
    [shop]
  );
  if (cached.rows[0] && new Date(cached.rows[0].expires_at).getTime() > Date.now() + 5 * 60 * 1000) {
    return cached.rows[0].access_token;
  }

  // For a Dev Dashboard app used only with a store in your own Shopify organization,
  // Shopify's client-credentials grant avoids a browser OAuth callback.
  const body = new URLSearchParams({
    client_id: required("SHOPIFY_API_KEY"),
    client_secret: required("SHOPIFY_API_SECRET"),
    grant_type: "client_credentials"
  });
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
    body,
    cache: "no-store"
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) {
    throw new Error(`Shopify token request failed (${response.status}): ${JSON.stringify(payload)}`);
  }
  const expiresIn = Number(payload.expires_in || 86400);
  await query(
    `INSERT INTO shopify_tokens (shop_domain, access_token, expires_at, updated_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 second'), NOW())
     ON CONFLICT (shop_domain) DO UPDATE SET
       access_token = EXCLUDED.access_token,
       expires_at = EXCLUDED.expires_at,
       updated_at = NOW()`,
    [shop, payload.access_token, expiresIn]
  );
  return payload.access_token as string;
}

/** One Admin API call. Throws on any error, including a field the app isn't allowed to read. */
export async function shopifyGraphql<T = any>(gql: string, variables: Record<string, unknown> = {}): Promise<T> {
  const shop = required("SHOPIFY_STORE_DOMAIN");
  const version = process.env.SHOPIFY_API_VERSION || "2026-10";
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`https://${shop}/admin/api/${version}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await getShopifyToken() },
      body: JSON.stringify({ query: gql, variables }),
      cache: "no-store"
    });
    const result: any = await response.json().catch(() => ({}));
    const codes: string[] = (result.errors && Array.isArray(result.errors) ? result.errors : []).map((e: any) => e?.extensions?.code);
    if (attempt < 1 && codes.includes("THROTTLED")) { await sleep(2_000); continue; }
    // The saved token may predate a permission that was just added: get a new one and ask again.
    if (attempt < 1 && (response.status === 401 || codes.includes("ACCESS_DENIED"))) {
      await query("DELETE FROM shopify_tokens WHERE shop_domain = $1", [shop]);
      continue;
    }
    if (!response.ok || result.errors) {
      const why = Array.isArray(result.errors) ? result.errors.map((e: any) => e?.message).join("; ") : `status ${response.status}`;
      throw new Error(`Shopify request failed: ${why}`);
    }
    return result.data as T;
  }
}

const ORDER_COLUMNS: Record<string, string> = {
  shopify_order_id: "text", order_number: "text", order_name: "text", created_at: "timestamptz",
  updated_at: "timestamptz", cancelled_at: "timestamptz", financial_status: "text", fulfillment_status: "text",
  total_amount: "numeric", total_price: "numeric", total_refunded: "numeric", currency_code: "text",
  payment_gateways: "jsonb", tags: "jsonb", line_items: "jsonb"
};

/** Bumped when the order query gains fields: the next run re-reads every order once. */
export const SHOPIFY_FIELDS_VERSION = 2;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Pulls every order changed since the last run, oldest change first, 100 per
 * page, and stops before `deadline` so it fits in one serverless call. The next
 * run continues from the saved point. Without the read_all_orders scope Shopify
 * only returns orders from the last 60 days.
 */
export async function syncShopifyOrders(deadline = Date.now() + 45_000) {
  await ensureSchema();
  const shop = required("SHOPIFY_STORE_DOMAIN");
  const version = process.env.SHOPIFY_API_VERSION || "2026-10";
  const token = await getShopifyToken();
  const state = await getState<{ updatedSince: string | null; fieldsVersion?: number }>("shopify_orders");
  // Orders saved before the product lines were fetched are read again once, from the start.
  const refetch = (state?.fieldsVersion ?? 1) < SHOPIFY_FIELDS_VERSION;
  if (refetch) await setState("shopify_orders", { updatedSince: null, fieldsVersion: SHOPIFY_FIELDS_VERSION });
  const since = refetch ? null : state?.updatedSince ?? null;
  const gql = `query Orders($cursor: String, $q: String) {
    orders(first: 35, after: $cursor, sortKey: UPDATED_AT, query: $q) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        name
        createdAt
        updatedAt
        cancelledAt
        displayFinancialStatus
        displayFulfillmentStatus
        currentTotalPriceSet { shopMoney { amount currencyCode } }
        totalPriceSet { shopMoney { amount } }
        totalRefundedSet { shopMoney { amount } }
        paymentGatewayNames
        tags
        lineItems(first: 8) { nodes { title sku quantity } }
      }
    }
  }`;
  // Query cost stays well under Shopify's 1000-point limit: about 35 × (7 + 2 + 8) ≈ 600.
  // Small overlap so edits made during the previous run are not missed.
  const q = since ? `updated_at:>='${new Date(new Date(since).getTime() - 10 * 60_000).toISOString()}'` : null;
  let cursor: string | null = null;
  let synced = 0;
  let complete = false;
  let newest = since;
  while (deadline - Date.now() > 6_000) {
    const response: Response = await fetch(`https://${shop}/admin/api/${version}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query: gql, variables: { cursor, q } }),
      cache: "no-store"
    });
    const result: any = await response.json();
    // Shopify limits query cost per second; wait for it to refill and ask again.
    if (result.errors?.some((e: any) => e?.extensions?.code === "THROTTLED")) {
      if (deadline - Date.now() < 9_000) break;
      await sleep(2_000);
      continue;
    }
    if (!response.ok || result.errors?.length) {
      throw new Error(`Shopify order query failed: ${JSON.stringify(result.errors || result)}`);
    }
    const page: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ShopifyOrder[] } = result.data.orders;
    const orders: ShopifyOrder[] = page.nodes;
    await upsertMany("shopify_orders", ORDER_COLUMNS, ["shopify_order_id"], orders.map((o) => ({
      shopify_order_id: o.id,
      order_number: o.id.replace(/^.*\//, ""),
      order_name: o.name,
      created_at: o.createdAt,
      updated_at: o.updatedAt,
      cancelled_at: o.cancelledAt,
      financial_status: o.displayFinancialStatus,
      fulfillment_status: o.displayFulfillmentStatus,
      total_amount: o.currentTotalPriceSet.shopMoney.amount,
      total_price: o.totalPriceSet?.shopMoney.amount ?? o.currentTotalPriceSet.shopMoney.amount,
      total_refunded: o.totalRefundedSet?.shopMoney.amount ?? 0,
      currency_code: o.currentTotalPriceSet.shopMoney.currencyCode,
      payment_gateways: o.paymentGatewayNames || [],
      tags: o.tags || [],
      // Product lines, for product names: title is the store's product title, sku the variant's.
      line_items: (o.lineItems?.nodes ?? []).map((l) => ({ title: text(l.title, 160), sku: text(l.sku, 120), units: Number(l.quantity) || 1 }))
    })), "synced_at = NOW()");
    synced += orders.length;
    for (const o of orders) if (!newest || o.updatedAt > newest) newest = o.updatedAt;
    // Pages are in updated order, so everything up to `newest` is saved.
    if (newest) await setState("shopify_orders", { updatedSince: newest, fieldsVersion: SHOPIFY_FIELDS_VERSION });
    if (!page.pageInfo.hasNextPage) { complete = true; break; }
    cursor = page.pageInfo.endCursor;
  }
  return { synced, complete };
}
