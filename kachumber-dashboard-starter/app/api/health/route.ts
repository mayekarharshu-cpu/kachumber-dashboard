import { NextResponse } from "next/server";
export async function GET() {
  return NextResponse.json({
    ok: true,
    app: "kachumber-dashboard",
    shopifyConfigured: Boolean(process.env.SHOPIFY_API_KEY && process.env.SHOPIFY_API_SECRET && process.env.SHOPIFY_STORE_DOMAIN),
    databaseConfigured: Boolean(process.env.DATABASE_URL)
  });
}
