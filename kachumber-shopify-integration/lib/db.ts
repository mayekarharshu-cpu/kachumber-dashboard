import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __kachumberPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __kachumberSchema: Promise<void> | undefined;
}

function getPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  if (!global.__kachumberPool) {
    const url = process.env.DATABASE_URL;
    // Neon needs SSL; a local Postgres for development usually has none.
    const local = /sslmode=disable/.test(url) || /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    global.__kachumberPool = new Pool({
      connectionString: url,
      ssl: local ? false : { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000
    });
  }
  return global.__kachumberPool;
}

type Runner = <T extends import("pg").QueryResultRow = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
let runner: Runner | null = null;

/** Tests can swap in another Postgres-compatible runner (e.g. PGlite). */
export function setQueryRunner(r: Runner | null) {
  runner = r;
  global.__kachumberSchema = undefined;
}

export async function query<T extends import("pg").QueryResultRow = any>(sql: string, params: unknown[] = []) {
  if (runner) return runner<T>(sql, params);
  return getPool().query<T>(sql, params);
}

// Each statement runs separately so this also works with drivers that reject
// multi-statement strings when parameters are used.
export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS shopify_tokens (
    shop_domain TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS shopify_orders (
    shopify_order_id TEXT PRIMARY KEY,
    order_name TEXT NOT NULL,
    created_at TIMESTAMPTZ,
    financial_status TEXT,
    fulfillment_status TEXT,
    total_amount NUMERIC(12,2),
    currency_code TEXT,
    payment_gateways JSONB NOT NULL DEFAULT '[]'::jsonb,
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS order_number TEXT`,
  `ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS total_price NUMERIC(12,2)`,
  `ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS total_refunded NUMERIC(12,2)`,
  `ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ`,
  `ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
  `UPDATE shopify_orders SET order_number = regexp_replace(shopify_order_id, '^.*/', '') WHERE order_number IS NULL`,
  `CREATE INDEX IF NOT EXISTS shopify_orders_number_idx ON shopify_orders (order_number)`,
  `ALTER TABLE shopify_orders ADD COLUMN IF NOT EXISTS line_items JSONB`,

  // Exchange & returns portal (lib/returns.ts). Customer contact details are never saved here:
  // the admin page reads them from Shopify when it is opened.
  `CREATE TABLE IF NOT EXISTS return_requests (
    id BIGSERIAL PRIMARY KEY,
    ref TEXT NOT NULL UNIQUE,
    order_id TEXT NOT NULL,
    order_name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('exchange', 'return')),
    status TEXT NOT NULL DEFAULT 'requested',
    is_cod BOOLEAN NOT NULL DEFAULT FALSE,
    note TEXT,
    delivered_at TIMESTAMPTZ,
    charge NUMERIC(12,2) NOT NULL DEFAULT 0,
    charge_status TEXT NOT NULL DEFAULT 'none',
    payment_link TEXT,
    credit_estimate NUMERIC(12,2),
    credit_issued NUMERIC(12,2),
    credit_reference TEXT,
    pickup_date DATE,
    pickup_details TEXT,
    replacement_ref TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS return_requests_order_idx ON return_requests (order_id)`,
  `CREATE INDEX IF NOT EXISTS return_requests_status_idx ON return_requests (status, created_at)`,
  // One row per piece. "active" is cleared when a request is rejected or cancelled.
  `CREATE TABLE IF NOT EXISTS return_items (
    id BIGSERIAL PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES return_requests(id) ON DELETE CASCADE,
    line_item_id TEXT NOT NULL,
    unit INTEGER NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    title TEXT NOT NULL,
    variant_title TEXT,
    variant_id TEXT,
    sku TEXT,
    image_url TEXT,
    price NUMERIC(12,2) NOT NULL,
    reason TEXT NOT NULL,
    new_variant_id TEXT,
    new_variant_title TEXT
  )`,
  // The same piece can't be in two open requests, even if both are sent at once.
  `CREATE UNIQUE INDEX IF NOT EXISTS return_items_one_open_idx ON return_items (line_item_id, unit) WHERE active`,
  `CREATE INDEX IF NOT EXISTS return_items_request_idx ON return_items (request_id)`,
  `CREATE TABLE IF NOT EXISTS return_photos (
    id BIGSERIAL PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES return_requests(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    data BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS return_photos_request_idx ON return_photos (request_id)`,
  `CREATE TABLE IF NOT EXISTS return_events (
    id BIGSERIAL PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES return_requests(id) ON DELETE CASCADE,
    at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL,
    message TEXT,
    internal_note TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS return_events_request_idx ON return_events (request_id)`,
  // Sign-in tries on the portal, for the limits. Keys are hashed.
  `CREATE TABLE IF NOT EXISTS return_attempts (
    id BIGSERIAL PRIMARY KEY,
    order_key TEXT NOT NULL,
    contact_key TEXT NOT NULL,
    failed BOOLEAN NOT NULL DEFAULT TRUE,
    at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS return_attempts_at_idx ON return_attempts (at)`,

  `CREATE TABLE IF NOT EXISTS unitee_tokens (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    uid TEXT NOT NULL,
    id_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS unitee_orders (
    order_id TEXT PRIMARY KEY,
    parent_order_id TEXT,
    store_order_name TEXT,
    order_date TIMESTAMPTZ,
    payment_method TEXT,
    status TEXT,
    tracking_status TEXT,
    stage TEXT NOT NULL,
    awb TEXT,
    courier TEXT,
    shipped_at TIMESTAMPTZ,
    last_status_at TIMESTAMPTZ,
    last_scan_status TEXT,
    last_scan_location TEXT,
    sub_total NUMERIC(12,2),
    total NUMERIC(12,2),
    unitee_total_price NUMERIC(12,2),
    unitee_shipping NUMERIC(12,2),
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    units INTEGER NOT NULL DEFAULT 0,
    pickup_pending_reason TEXT,
    shipping_failed_reason TEXT,
    shipping_attempts INTEGER,
    unitee_delayed BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE unitee_orders ADD COLUMN IF NOT EXISTS parent_order_id TEXT`,
  // Set by the live sync: is this order on Unitee's own "pending" tab right now?
  `ALTER TABLE unitee_orders ADD COLUMN IF NOT EXISTS in_pending_tab BOOLEAN`,
  `ALTER TABLE unitee_orders ADD COLUMN IF NOT EXISTS pickup_deadline TIMESTAMPTZ`,
  // When the live sync last re-read this order on its own (see syncUniteeActive).
  `ALTER TABLE unitee_orders ADD COLUMN IF NOT EXISTS refreshed_at TIMESTAMPTZ`,
  `CREATE INDEX IF NOT EXISTS unitee_orders_stage_idx ON unitee_orders (stage)`,
  `CREATE INDEX IF NOT EXISTS unitee_orders_date_idx ON unitee_orders (order_date)`,
  `CREATE INDEX IF NOT EXISTS unitee_orders_parent_idx ON unitee_orders (parent_order_id)`,
  `CREATE TABLE IF NOT EXISTS unitee_tickets (
    ticket_id TEXT PRIMARY KEY,
    order_ref TEXT,
    category TEXT,
    status TEXT,
    expected_resolution TEXT,
    priority TEXT,
    summary TEXT,
    affected_skus JSONB NOT NULL DEFAULT '[]'::jsonb,
    has_admin_reply BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS unitee_wallet_lines (
    txn_id TEXT NOT NULL,
    line_no INTEGER NOT NULL,
    kind TEXT NOT NULL,
    order_id TEXT,
    amount_signed NUMERIC(12,2) NOT NULL,
    occurred_at TIMESTAMPTZ,
    raw_type TEXT,
    PRIMARY KEY (txn_id, line_no)
  )`,
  `CREATE INDEX IF NOT EXISTS unitee_wallet_order_idx ON unitee_wallet_lines (order_id)`,
  `CREATE TABLE IF NOT EXISTS sync_state (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS sync_log (
    id BIGSERIAL PRIMARY KEY,
    source TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ok BOOLEAN NOT NULL,
    detail JSONB NOT NULL DEFAULT '{}'::jsonb
  )`
];

// Bump SCHEMA_VERSION on any change below. Until then a cold start costs one
// query instead of ~30 (each a round trip to the database).
export const SCHEMA_VERSION = 9;
// Bump when the views below change; they are then dropped and recreated once.
export const VIEW_VERSION = 8;
export const VIEW_STATEMENTS = [
  // One row per order across both systems, with stage, delay and profit.
  // Profit rules (documented in README_UNITEE_SYNC.md):
  //   revenue counts once money is actually in: delivered orders, or prepaid
  //   orders that were not cancelled; COD orders that came back (RTO) earn 0.
  //   cost = what Unitee took from the wallet for the order (falls back to the
  //   order's UniteeTotalPrice until the wallet history has been synced),
  //   plus RTO / return fees, minus credit notes.
  `CREATE OR REPLACE VIEW order_overview AS
  WITH wallet AS (
    SELECT order_id,
      SUM(CASE WHEN kind IN ('order_charge','exchange_charge') THEN -amount_signed ELSE 0 END) AS fulfilment_cost,
      SUM(CASE WHEN kind IN ('rto_fee','return_fee') THEN -amount_signed ELSE 0 END) AS return_cost,
      SUM(CASE WHEN kind = 'credit_note' THEN amount_signed ELSE 0 END) AS credits,
      BOOL_OR(kind IN ('order_charge','exchange_charge')) AS has_charge
    FROM unitee_wallet_lines WHERE order_id IS NOT NULL GROUP BY order_id
  ), joined AS (
    SELECT
      COALESCE(u.order_id, s.order_number) AS order_id,
      u.parent_order_id,
      -- Exchange / replacement shipments: no new revenue, and their wallet
      -- costs are already booked on the original order.
      u.parent_order_id IS NOT NULL AS is_exchange,
      COALESCE(s.order_name, u.store_order_name, sp.order_name || ' (exchange)', u.order_id) AS order_name,
      COALESCE(s.created_at, u.order_date) AS order_date,
      COALESCE(u.payment_method,
        CASE WHEN s.payment_gateways::text ILIKE '%cash on delivery%' OR s.payment_gateways::text ILIKE '%cod%' THEN 'COD'
             WHEN s.shopify_order_id IS NOT NULL THEN 'PREPAID' END) AS payment_method,
      CASE
        WHEN s.cancelled_at IS NOT NULL THEN 'cancelled'
        -- No courier scan and not on Unitee's own pending list: Unitee treats it as dead.
        -- Not on Unitee's pending list any more: Unitee has stopped working on it.
        WHEN u.stage = 'pending' AND u.in_pending_tab IS FALSE THEN 'unknown'
        WHEN u.order_id IS NOT NULL THEN u.stage
        ELSE 'not_in_unitee'
      END AS stage,
      u.order_id IS NOT NULL AS in_unitee,
      s.shopify_order_id IS NOT NULL AS in_shopify,
      u.tracking_status, u.awb, u.courier, u.shipped_at, u.last_status_at,
      u.last_scan_status, u.last_scan_location, u.units, u.items,
      u.pickup_pending_reason, u.shipping_failed_reason, COALESCE(u.unitee_delayed, FALSE) AS unitee_delayed,
      u.pickup_deadline, u.in_pending_tab,
      s.financial_status, s.fulfillment_status,
      CASE WHEN u.parent_order_id IS NOT NULL THEN 0 ELSE COALESCE(s.total_price, s.total_amount, u.total, u.sub_total, 0) END AS gross,
      COALESCE(s.total_refunded, 0) AS refunded,
      CASE WHEN w.has_charge THEN w.fulfilment_cost
           WHEN u.parent_order_id IS NOT NULL THEN 0
           ELSE COALESCE(u.unitee_total_price, 0) END AS fulfilment_cost,
      COALESCE(w.return_cost, 0) AS return_cost,
      COALESCE(w.credits, 0) AS credits,
      COALESCE(w.has_charge, FALSE) AS cost_from_wallet
    FROM unitee_orders u
    FULL OUTER JOIN shopify_orders s ON s.order_number = u.order_id
    LEFT JOIN shopify_orders sp ON sp.order_number = u.parent_order_id
    LEFT JOIN wallet w ON w.order_id = COALESCE(u.order_id, s.order_number) AND u.parent_order_id IS NULL
  )
  , flagged AS (
  SELECT j.*,
    CASE
      WHEN j.stage = 'cancelled' THEN 0
      WHEN j.stage IN ('rto','returned') AND j.payment_method = 'COD' THEN 0
      WHEN j.stage = 'delivered' OR j.payment_method = 'PREPAID' THEN GREATEST(j.gross - j.refunded, 0)
      ELSE 0
    END AS revenue,
    CASE WHEN j.payment_method = 'COD' AND j.stage IN ('pending','in_transit','ndr') THEN j.gross ELSE 0 END AS cod_pending,
    j.stage IN ('delivered','rto','returned','cancelled') AS settled,
    CASE
      WHEN j.stage = 'lost' THEN TRUE
      WHEN j.stage IN ('pending','in_transit','ndr') AND j.unitee_delayed THEN TRUE
      WHEN j.stage = 'pending' AND (j.order_date < NOW() - INTERVAL '3 days' OR j.pickup_deadline < NOW()) THEN TRUE
      WHEN j.stage = 'in_transit' AND COALESCE(j.shipped_at, j.order_date) < NOW() - INTERVAL '8 days' THEN TRUE
      WHEN j.stage = 'not_in_unitee' AND j.fulfillment_status IS DISTINCT FROM 'FULFILLED' AND j.order_date < NOW() - INTERVAL '2 days' THEN TRUE
      ELSE FALSE
    END AS delayed
  FROM joined j
  )
  SELECT f.*,
    CASE WHEN f.stage = 'lost' THEN 'Lost by courier'
         WHEN f.delayed THEN COALESCE(f.pickup_pending_reason, f.shipping_failed_reason,
      CASE
        WHEN f.stage = 'lost' THEN 'Lost by courier'
        WHEN f.stage = 'not_in_unitee' THEN 'Not confirmed in Unitee'
        WHEN f.stage = 'pending' AND f.pickup_deadline < NOW() THEN 'Pickup deadline passed'
        WHEN f.stage = 'pending' AND f.awb IS NOT NULL THEN 'Waiting for courier pickup'
        WHEN f.stage = 'pending' THEN 'Not shipped yet'
        WHEN f.stage = 'in_transit' THEN 'In transit for over 8 days'
        ELSE 'Flagged as delayed by Unitee'
      END) END AS delay_reason
  FROM flagged f`,
  `CREATE OR REPLACE VIEW order_profit AS
  SELECT o.*,
    o.revenue - o.fulfilment_cost - o.return_cost + o.credits AS profit
  FROM order_overview o`,

  // The pages read these saved copies instead of recomputing the join above on
  // every request. refreshFacts() rebuilds them after each sync (every 30 min).
  `CREATE MATERIALIZED VIEW order_facts AS SELECT * FROM order_profit`,
  `CREATE INDEX order_facts_date_idx ON order_facts (order_date)`,
  `CREATE INDEX order_facts_id_idx ON order_facts (order_id)`,
  `CREATE INDEX order_facts_stage_idx ON order_facts (stage)`,

  // One row per product line of a Unitee order (exchanges excluded). The
  // order's real revenue is split between its lines by selling price, and its
  // real cost (wallet charge + RTO/return fees − credit notes) by Unitee's
  // per-item cost; when those are missing, by units. So product totals add up
  // to the order totals. A product is a Shopify product (all its sizes and
  // variants); lines without the Shopify id borrow it from other lines with
  // the same SKU or the same name, else are grouped by name, else by SKU.
  // The name is the store's product title: from Unitee's copy of the line,
  // else from the Shopify order's own line (same order and SKU, or the order's
  // only line), else from any Shopify line with that SKU, else Unitee's artwork name.
  `CREATE MATERIALIZED VIEW product_lines AS
  WITH lines AS (
    SELECT o.order_id, o.order_name, o.order_date, o.stage, o.payment_method, o.settled,
      o.revenue AS order_revenue, o.fulfilment_cost + o.return_cost - o.credits AS order_cost,
      x.n AS line_no,
      NULLIF(x.i->>'sku', '') AS sku,
      UPPER(COALESCE(NULLIF(x.i->>'size', ''), substring(x.i->>'sku' from '(?i)-(XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|5XL)$'))) AS size,
      NULLIF(x.i->>'name', '') AS unitee_name,
      NULLIF(x.i->>'design', '') AS design_name,
      COUNT(*) OVER (PARTITION BY o.order_id) AS order_lines,
      NULLIF(x.i->>'product_id', '') AS shopify_product_id,
      GREATEST(COALESCE((x.i->>'units')::numeric, 1), 1) AS units,
      (x.i->>'price')::numeric AS unit_price,
      (x.i->>'cost')::numeric AS unit_cost,
      (x.i->>'blank')::numeric AS unit_blank,
      (x.i->>'print')::numeric AS unit_print
    FROM order_facts o
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END)
      WITH ORDINALITY AS x(i, n)
    WHERE o.in_unitee AND NOT o.is_exchange
  ), shop AS (
    SELECT s.order_number, s.created_at, NULLIF(li.i->>'sku', '') AS sku, NULLIF(li.i->>'title', '') AS title,
      COUNT(*) OVER (PARTITION BY s.order_number) AS order_lines
    FROM shopify_orders s
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.line_items) = 'array' THEN s.line_items ELSE '[]'::jsonb END) AS li(i)
  ), by_order_sku AS (
    SELECT DISTINCT ON (order_number, sku) order_number, sku, title FROM shop
    WHERE sku IS NOT NULL AND title IS NOT NULL ORDER BY order_number, sku
  ), single AS (
    SELECT order_number, title FROM shop WHERE order_lines = 1 AND title IS NOT NULL
  ), by_sku AS (
    SELECT DISTINCT ON (sku) sku, title FROM shop
    WHERE sku IS NOT NULL AND title IS NOT NULL ORDER BY sku, created_at DESC NULLS LAST
  ), by_base AS (
    SELECT DISTINCT ON (b) b, title FROM (
      SELECT regexp_replace(sku, '-(XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|5XL|FREE)$', '', 'i') AS b, title, created_at FROM shop
      WHERE sku IS NOT NULL AND title IS NOT NULL) t
    ORDER BY b, created_at DESC NULLS LAST
  ), based AS (
    SELECT l.*, NULLIF(regexp_replace(l.sku, '-(XXS|XS|S|M|L|XL|XXL|XXXL|2XL|3XL|4XL|5XL|FREE)$', '', 'i'), '') AS sku_base
    FROM lines l
  ), named AS (
    SELECT b.*, COALESCE(b.unitee_name, os.title, one.title, ks.title, kb.title, b.design_name) AS product_name
    FROM based b
    LEFT JOIN by_order_sku os ON os.order_number = b.order_id AND os.sku = b.sku
    LEFT JOIN single one ON one.order_number = b.order_id AND b.order_lines = 1
    LEFT JOIN by_sku ks ON ks.sku = b.sku
    LEFT JOIN by_base kb ON kb.b = b.sku_base
  ), idmap AS (
    SELECT sku_base, MIN(shopify_product_id) AS shopify_product_id FROM named
    WHERE sku_base IS NOT NULL AND shopify_product_id IS NOT NULL GROUP BY sku_base
  ), namemap AS (
    SELECT UPPER(product_name) AS name, MIN(shopify_product_id) AS shopify_product_id FROM named
    WHERE product_name IS NOT NULL AND shopify_product_id IS NOT NULL GROUP BY 1
  ), keyed AS (
    SELECT b.*,
      COALESCE('shopify:' || COALESCE(b.shopify_product_id, m.shopify_product_id, nm.shopify_product_id),
        'name:' || UPPER(b.product_name), 'sku:' || b.sku_base, 'unknown') AS product_key,
      SUM(COALESCE(b.unit_price, 0) * b.units) OVER w AS price_sum,
      SUM(COALESCE(b.unit_cost, 0) * b.units) OVER w AS cost_sum,
      SUM(b.units) OVER w AS units_sum
    FROM named b
    LEFT JOIN idmap m ON m.sku_base = b.sku_base
    LEFT JOIN namemap nm ON nm.name = UPPER(b.product_name)
    WINDOW w AS (PARTITION BY b.order_id)
  )
  SELECT order_id, line_no, order_name, order_date, stage, payment_method, settled,
    product_key, product_name, COALESCE(shopify_product_id, CASE WHEN product_key LIKE 'shopify:%' THEN SUBSTRING(product_key FROM 9) END) AS shopify_product_id,
    sku, sku_base, size, units, unit_price, unit_cost, unit_blank, unit_print,
    order_revenue * CASE WHEN price_sum > 0 THEN COALESCE(unit_price, 0) * units / price_sum ELSE units / units_sum END AS revenue,
    order_cost * CASE WHEN cost_sum > 0 THEN COALESCE(unit_cost, 0) * units / cost_sum ELSE units / units_sum END AS cost
  FROM keyed`,
  `CREATE INDEX product_lines_date_idx ON product_lines (order_date)`,
  `CREATE INDEX product_lines_key_idx ON product_lines (product_key)`,
  `CREATE INDEX product_lines_order_idx ON product_lines (order_id)`
];

/** Rebuild the saved copies the pages read. Called after every sync. */
export async function refreshFacts() {
  await query("REFRESH MATERIALIZED VIEW order_facts");
  await query("REFRESH MATERIALIZED VIEW product_lines");
  await setState("facts_refreshed_at", { at: new Date().toISOString() });
}

export async function ensureSchema() {
  if (!global.__kachumberSchema) {
    global.__kachumberSchema = (async () => {
      // Fast path: the database is already on this version.
      const ready = await query<{ value: number }>("SELECT value FROM sync_state WHERE key = 'schema_version'").catch(() => null);
      if (Number(ready?.rows[0]?.value) === SCHEMA_VERSION) return;

      // A pull request's preview link may share the live database. Upgrading it from a preview
      // would break the live site (its older code can't drop views the new ones depend on), so
      // only the live site upgrades it, right after the merge.
      if (process.env.VERCEL_ENV === "preview") {
        throw new Error("This preview uses the live database and doesn't upgrade it. The new pages work on the live site after the merge.");
      }

      for (const sql of SCHEMA_STATEMENTS) await query(sql);
      const v = await query<{ value: number }>("SELECT value FROM sync_state WHERE key = 'view_version'");
      const current = Number(v.rows[0]?.value ?? 0);
      const exists = await query<{ n: number }>("SELECT COUNT(*)::int AS n FROM pg_matviews WHERE matviewname = 'product_lines'");
      if (current !== VIEW_VERSION || !exists.rows[0]?.n) {
        await query("DROP MATERIALIZED VIEW IF EXISTS product_lines");
        await query("DROP MATERIALIZED VIEW IF EXISTS order_facts");
        await query("DROP VIEW IF EXISTS order_profit");
        await query("DROP VIEW IF EXISTS order_overview");
        for (const sql of VIEW_STATEMENTS) await query(sql);
        await setState("view_version", VIEW_VERSION);
        await setState("facts_refreshed_at", { at: new Date().toISOString() });
      }
      await setState("schema_version", SCHEMA_VERSION);
    })().catch((e) => { global.__kachumberSchema = undefined; throw e; });
  }
  return global.__kachumberSchema;
}

/** Insert or update many rows in one statement using jsonb_to_recordset. */
export async function upsertMany(
  table: string,
  columns: Record<string, string>, // column -> Postgres type
  key: string[],
  rows: Record<string, unknown>[],
  extraUpdate = ""
) {
  if (!rows.length) return 0;
  const cols = Object.keys(columns);
  const recordDef = cols.map((c) => `${c} ${columns[c]}`).join(", ");
  const updates = cols.filter((c) => !key.includes(c)).map((c) => `${c} = EXCLUDED.${c}`);
  if (extraUpdate) updates.push(extraUpdate);
  const payload = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
  await query(
    `INSERT INTO ${table} (${cols.join(", ")})
     SELECT ${cols.join(", ")} FROM jsonb_to_recordset($1::jsonb) AS x(${recordDef})
     ON CONFLICT (${key.join(", ")}) DO UPDATE SET ${updates.join(", ")}`,
    [JSON.stringify(payload)]
  );
  return rows.length;
}

export async function getState<T>(key: string): Promise<T | null> {
  const r = await query<{ value: T }>("SELECT value FROM sync_state WHERE key = $1", [key]);
  return r.rows[0]?.value ?? null;
}

export async function setState(key: string, value: unknown) {
  await query(
    `INSERT INTO sync_state (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

export async function logSync(source: string, startedAt: Date, ok: boolean, detail: unknown) {
  await query(
    "INSERT INTO sync_log (source, started_at, ok, detail) VALUES ($1, $2, $3, $4::jsonb)",
    [source, startedAt.toISOString(), ok, JSON.stringify(detail ?? {})]
  );
  await query("DELETE FROM sync_log WHERE id IN (SELECT id FROM sync_log ORDER BY id DESC OFFSET 500)");
}
