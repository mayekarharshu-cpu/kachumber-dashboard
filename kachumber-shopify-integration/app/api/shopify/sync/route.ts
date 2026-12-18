import { NextResponse } from "next/server";
import { hasDashboardSession } from "@/lib/auth";
import { syncShopifyOrders } from "@/lib/shopify";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  if (!await hasDashboardSession()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const count = await syncShopifyOrders();
    return NextResponse.json({ ok: true, synced: count });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
