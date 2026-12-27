import { NextRequest } from "next/server";
import { cancelRequest, createRequest, PortalError, verifyCustomer, verifyProxy, viewByToken } from "@/lib/returns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Problems come back as 200 + ok:false, so Shopify passes the message through instead of its own error page.
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  if (!verifyProxy(new URL(request.url).search)) return reply({ ok: false, error: "Not allowed." }, 401);
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 4_200_000) throw new PortalError("Those photos are too large. Remove one and try again.");
    const b = await request.json().catch(() => null);
    if (!b || typeof b !== "object") throw new PortalError("Something went wrong. Please try again.");
    switch (b.action) {
      case "verify": return reply({ ok: true, ...(await verifyCustomer(b.order, b.contact)) });
      case "view": return reply({ ok: true, ...(await viewByToken(b.token)) });
      case "create": return reply({ ok: true, ...(await createRequest(b.token, b)) });
      case "cancel": return reply({ ok: true, ...(await cancelRequest(b.token, b.ref)) });
      default: throw new PortalError("Something went wrong. Please try again.");
    }
  } catch (e) {
    if (e instanceof PortalError) return reply({ ok: false, error: e.message, ended: /session has ended/.test(e.message) });
    console.error("returns portal:", e instanceof Error ? e.message : e);
    return reply({ ok: false, error: "We couldn't do that right now. Please try again in a few minutes, or message us on WhatsApp." });
  }
}
