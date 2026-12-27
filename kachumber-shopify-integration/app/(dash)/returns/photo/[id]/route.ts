import { hasDashboardSession } from "@/lib/auth";
import { ensureSchema, query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!await hasDashboardSession()) return new Response("Sign in first", { status: 401 });
  if (!/^\d{1,18}$/.test(params.id)) return new Response("Not found", { status: 404 });
  await ensureSchema();
  const p = (await query<{ mime: string; data: string }>("SELECT mime, encode(data, 'base64') AS data FROM return_photos WHERE id = $1", [params.id])).rows[0];
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(p.data, "base64")), { headers: { "Content-Type": p.mime, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'", "Cache-Control": "private, max-age=3600" } });
}
