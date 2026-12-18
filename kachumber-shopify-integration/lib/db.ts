import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __kachumberPool: Pool | undefined;
}

function getPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  if (!global.__kachumberPool) {
    global.__kachumberPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000
    });
  }
  return global.__kachumberPool;
}

export async function query<T extends import("pg").QueryResultRow = any>(sql: string, params: unknown[] = []) {
  return getPool().query<T>(sql, params);
}

export async function ensureSchema() {
  await query(`
    CREATE TABLE IF NOT EXISTS shopify_tokens (
      shop_domain TEXT PRIMARY KEY,
      access_token TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS shopify_orders (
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
    );
  `);
}
