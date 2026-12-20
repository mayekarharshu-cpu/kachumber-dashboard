import { NextResponse } from "next/server";
import { hasDashboardSession } from "@/lib/auth";
import { syncShopifyOrders } from "@/lib/shopify";
export const runtime = "nodejs";
export const maxDuration = 60;

// Shopify-only sync, kept for compatibility. The dashboard now uses /api/sync.
export async function POST() {
  if (!await hasDashboardSession()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const r = await syncShopifyOrders(Date.now() + 50_000);
    return NextResponse.json({ ok: true, ...r });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
