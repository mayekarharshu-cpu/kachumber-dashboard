import { query, ensureSchema } from "./db";

type ShopifyOrder = {
  id: string;
  name: string;
  createdAt: string;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string | null;
  currentTotalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  paymentGatewayNames: string[];
  tags: string[];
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

export async function syncShopifyOrders() {
  await ensureSchema();
  const shop = required("SHOPIFY_STORE_DOMAIN");
  const version = process.env.SHOPIFY_API_VERSION || "2026-10";
  const token = await getShopifyToken();
  const gql = `query RecentOrders {
    orders(first: 100, sortKey: CREATED_AT, reverse: true) {
      edges {
        node {
          id
          name
          createdAt
          displayFinancialStatus
          displayFulfillmentStatus
          currentTotalPriceSet { shopMoney { amount currencyCode } }
          paymentGatewayNames
          tags
        }
      }
    }
  }`;
  const response = await fetch(`https://${shop}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": token
    },
    body: JSON.stringify({ query: gql }),
    cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length) {
    throw new Error(`Shopify order query failed: ${JSON.stringify(result.errors || result)}`);
  }
  const orders: ShopifyOrder[] = result.data.orders.edges.map((edge: {node: ShopifyOrder}) => edge.node);
  for (const order of orders) {
    await query(
      `INSERT INTO shopify_orders
       (shopify_order_id, order_name, created_at, financial_status, fulfillment_status,
        total_amount, currency_code, payment_gateways, tags, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,NOW())
       ON CONFLICT (shopify_order_id) DO UPDATE SET
        order_name=EXCLUDED.order_name, created_at=EXCLUDED.created_at,
        financial_status=EXCLUDED.financial_status, fulfillment_status=EXCLUDED.fulfillment_status,
        total_amount=EXCLUDED.total_amount, currency_code=EXCLUDED.currency_code,
        payment_gateways=EXCLUDED.payment_gateways, tags=EXCLUDED.tags, synced_at=NOW()`,
      [
        order.id, order.name, order.createdAt, order.displayFinancialStatus,
        order.displayFulfillmentStatus, order.currentTotalPriceSet.shopMoney.amount,
        order.currentTotalPriceSet.shopMoney.currencyCode,
        JSON.stringify(order.paymentGatewayNames || []), JSON.stringify(order.tags || [])
      ]
    );
  }
  return orders.length;
}
