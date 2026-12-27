import { randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { DEFAULT_SETTINGS, getSettings, verifyProxy } from "@/lib/returns";
import { portalHtml } from "@/lib/returns-page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** kachumber.in/apps/returns, through Shopify's app proxy. */
export async function GET(request: NextRequest) {
  if (!verifyProxy(new URL(request.url).search)) return new Response("Open this page at kachumber.in/apps/returns", { status: 401 });
  const nonce = randomBytes(16).toString("base64");
  const settings = await getSettings().catch(() => DEFAULT_SETTINGS);
  return new Response(portalHtml(nonce, settings), { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src 'self' https://cdn.shopify.com data: blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`
  } });
}
