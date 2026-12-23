import { NextResponse } from "next/server";
import { regions } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    app: "kachumber-dashboard",
    shopifyConfigured: Boolean(process.env.SHOPIFY_API_KEY && process.env.SHOPIFY_API_SECRET && process.env.SHOPIFY_STORE_DOMAIN),
    uniteeConfigured: Boolean(process.env.UNITEE_EMAIL && process.env.UNITEE_PASSWORD),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    cronConfigured: Boolean(process.env.CRON_SECRET),
    regions: regions()
  });
}
