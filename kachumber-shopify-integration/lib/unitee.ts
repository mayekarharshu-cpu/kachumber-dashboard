// Unitee has no official public API. This uses the same endpoints as the
// unitee.in web app, signed in as the Kachumber Unitee account. It only reads.
// If Unitee changes their app, these calls may need updating.
import { ensureSchema, query, upsertMany, getState, setState } from "./db";
import { mapOrder, mapTicket, mapWalletTxn, fsFields, type UniteeOrderRow, type WalletLine } from "./unitee-map";

const API_BASE = process.env.UNITEE_API_BASE || "https://server.unitee.in";
// Public Firebase web key from Unitee's own site (not a secret; it identifies their Firebase project).
const FIREBASE_KEY = process.env.UNITEE_FIREBASE_API_KEY || "AIzaSyACATo2AzF_DLqWuGmDkgIWCinCFs9LXps";
const FIREBASE_PROJECT = process.env.UNITEE_FIREBASE_PROJECT || "unitee-75d87";
const PAGE = 200;

type Session = { uid: string; idToken: string };

function creds() {
  const email = process.env.UNITEE_EMAIL;
  const password = process.env.UNITEE_PASSWORD;
  if (!email || !password) throw new Error("UNITEE_EMAIL and UNITEE_PASSWORD are not configured");
  return { email, password };
}

async function saveSession(email: string, uid: string, idToken: string, refreshToken: string, expiresIn: number) {
  await query(
    `INSERT INTO unitee_tokens (id, email, uid, id_token, refresh_token, expires_at, updated_at)
     VALUES ('default', $1, $2, $3, $4, NOW() + ($5 * INTERVAL '1 second'), NOW())
     ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, uid = EXCLUDED.uid, id_token = EXCLUDED.id_token,
       refresh_token = EXCLUDED.refresh_token, expires_at = EXCLUDED.expires_at, updated_at = NOW()`,
    [email, uid, idToken, refreshToken, expiresIn]
  );
  return { uid, idToken };
}

async function signIn(): Promise<Session> {
  const { email, password } = creds();
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
    cache: "no-store"
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.idToken) {
    const reason = body?.error?.message || res.status;
    throw new Error(`Unitee sign-in failed (${reason}). Check UNITEE_EMAIL / UNITEE_PASSWORD.`);
  }
  return saveSession(email, body.localId, body.idToken, body.refreshToken, Number(body.expiresIn || 3600));
}

async function refresh(email: string, refreshToken: string): Promise<Session | null> {
  const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }),
    cache: "no-store"
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.id_token) return null;
  return saveSession(email, body.user_id, body.id_token, body.refresh_token, Number(body.expires_in || 3600));
}

let cached: (Session & { exp: number }) | null = null;

export async function getUniteeSession(force = false): Promise<Session> {
  await ensureSchema();
  const { email } = creds();
  if (!force && cached && cached.exp > Date.now() + 5 * 60_000) return cached;
  const r = await query<{ email: string; uid: string; id_token: string; refresh_token: string; expires_at: Date }>(
    "SELECT email, uid, id_token, refresh_token, expires_at FROM unitee_tokens WHERE id = 'default'"
  );
  const row = r.rows[0] && r.rows[0].email === email ? r.rows[0] : null;
  let s: Session | null = null;
  if (!force && row && new Date(row.expires_at).getTime() > Date.now() + 5 * 60_000) s = { uid: row.uid, idToken: row.id_token };
  if (!s && row) s = await refresh(email, row.refresh_token);
  if (!s) s = await signIn();
  cached = { ...s, exp: Date.now() + 50 * 60_000 };
  return s;
}

async function authed(url: string, init: RequestInit = {}): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = await getUniteeSession(attempt > 0);
    const res = await fetch(url.replace("{uid}", s.uid), {
      ...init,
      headers: { ...(init.headers || {}), Authorization: `Bearer ${s.idToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(25_000)
    });
    if (res.status === 401 || res.status === 403) { cached = null; continue; }
    if (!res.ok) throw new Error(`Unitee ${url.split("?")[0].replace(API_BASE, "")} → HTTP ${res.status}`);
    return res.json();
  }
  throw new Error("Unitee rejected the login token twice; check the account credentials.");
}

const ORDER_COLUMNS: Record<string, string> = {
  order_id: "text", parent_order_id: "text", store_order_name: "text", order_date: "timestamptz", payment_method: "text", status: "text",
  tracking_status: "text", stage: "text", awb: "text", courier: "text", shipped_at: "timestamptz",
  last_status_at: "timestamptz", last_scan_status: "text", last_scan_location: "text", sub_total: "numeric",
  total: "numeric", unitee_total_price: "numeric", unitee_shipping: "numeric", items: "jsonb", units: "integer",
  pickup_pending_reason: "text", shipping_failed_reason: "text", shipping_attempts: "integer", updated_at: "timestamptz",
  pickup_deadline: "timestamptz"
};

async function saveOrders(raw: any[]) {
  const rows = raw.map(mapOrder).filter((r): r is UniteeOrderRow => r !== null);
  // Same order can appear twice in one page set; keep the last copy.
  const unique = Array.from(new Map(rows.map((r) => [r.order_id, r] as const)).values());
  await upsertMany("unitee_orders", ORDER_COLUMNS, ["order_id"], unique, "last_seen_at = NOW()");
  return unique.map((r) => r.order_id);
}

type Deadline = number;
const timeLeft = (d: Deadline) => d - Date.now();

async function fetchTab(tab: string, deadline: Deadline, startCursor: string | null = null) {
  const ids: string[] = [];
  let cursor = startCursor;
  let complete = false;
  let pages = 0;
  while (timeLeft(deadline) > 6_000) {
    const qs = `limit=${PAGE}` + (cursor ? `&lastDoc=${encodeURIComponent(cursor)}` : "");
    const body = await authed(`${API_BASE}/api/orders/users/{uid}/orders/tab/${tab}?${qs}`);
    const orders: any[] = body.orders || [];
    ids.push(...(await saveOrders(orders)));
    pages++;
    cursor = body.lastVisible ?? null;
    if (!body.hasMore || !cursor || !orders.length) { complete = true; break; }
  }
  return { ids, complete, cursor, pages };
}

/** Live orders: not shipped, in transit, NDR, and Unitee's own "delayed" list. */
export async function syncUniteeActive(deadline: Deadline) {
  const startedAt = new Date();
  const counts: Record<string, number> = {};
  for (const tab of ["pending", "in-transit", "ndr"]) {
    const r = await fetchTab(tab, deadline);
    counts[tab] = r.ids.length;
    if (!r.complete) return { counts, complete: false };
    if (tab === "pending") {
      await query("UPDATE unitee_orders SET in_pending_tab = (order_id = ANY($1::text[]))", [r.ids]);
    }
  }
  const delayed = await fetchTab("delayed", deadline);
  counts.delayed = delayed.ids.length;
  if (delayed.complete) {
    await query("UPDATE unitee_orders SET unitee_delayed = (order_id = ANY($1::text[]))", [delayed.ids]);
  }

  // Orders we still think are live but were not in any live tab have moved on
  // (delivered, RTO, ...). Re-read them one by one, oldest first. Some never
  // leave a live stage (e.g. stuck "pickup pending"), so each order is re-read
  // at most every 6 hours to keep frequent syncs light on Unitee.
  const stale = await query<{ order_id: string }>(
    `SELECT order_id FROM unitee_orders WHERE stage IN ('pending','in_transit','ndr') AND last_seen_at < $1
       AND (refreshed_at IS NULL OR refreshed_at < NOW() - INTERVAL '6 hours')
     ORDER BY refreshed_at NULLS FIRST, last_seen_at LIMIT 120`,
    [startedAt.toISOString()]
  );
  let refreshed = 0;
  const queue = stale.rows.map((r) => r.order_id);
  while (queue.length && timeLeft(deadline) > 6_000) {
    const batch = queue.splice(0, 6);
    const docs = await Promise.all(batch.map((id) =>
      authed(`${API_BASE}/api/orders/users/{uid}/orders/${encodeURIComponent(id)}`).catch(() => null)));
    refreshed += (await saveOrders(docs.filter(Boolean))).length;
    await query("UPDATE unitee_orders SET refreshed_at = NOW() WHERE order_id = ANY($1::text[])", [batch]);
  }
  return { counts, refreshed, complete: delayed.complete && queue.length === 0 };
}

/**
 * Bump when mapOrder starts saving something new about every order; the next
 * sync then re-reads all orders once so old orders get it too.
 * 2: product name, Shopify product, selling price and Unitee cost per item.
 */
export const ORDER_FIELDS_VERSION = 2;

type SweepState = { cursor: string | null; pages: number; startedAt: string; fieldsVersion?: number };

/** Walks every Unitee order, 200 at a time, resuming where the last run stopped. */
export async function syncUniteeSweep(deadline: Deadline) {
  const saved = await getState<SweepState>("unitee_sweep");
  // A pass that starts now reads everything with the current mapOrder. A pass that an older
  // version started is restarted, so the new fields arrive in one pass instead of two.
  const current = saved?.cursor && (saved.fieldsVersion ?? 1) >= ORDER_FIELDS_VERSION;
  const state: SweepState = current ? saved! : { cursor: null, pages: 0, startedAt: new Date().toISOString(), fieldsVersion: ORDER_FIELDS_VERSION };
  const r = await fetchTab("all", deadline, state.cursor);
  if (r.complete) {
    await setState("unitee_sweep", { cursor: null, pages: 0, startedAt: new Date().toISOString() });
    await setState("unitee_sweep_last_complete", { at: new Date().toISOString(), pages: state.pages + r.pages, fieldsVersion: state.fieldsVersion ?? 1 });
  } else {
    await setState("unitee_sweep", { ...state, cursor: r.cursor, pages: state.pages + r.pages });
  }
  return { saved: r.ids.length, pagesSoFar: state.pages + r.pages, complete: r.complete };
}

const TICKET_COLUMNS: Record<string, string> = {
  ticket_id: "text", order_ref: "text", category: "text", status: "text", expected_resolution: "text",
  priority: "text", summary: "text", affected_skus: "jsonb", has_admin_reply: "boolean",
  created_at: "timestamptz", updated_at: "timestamptz", resolved_at: "timestamptz"
};

export async function syncUniteeTickets(deadline: Deadline) {
  let page = 1;
  let saved = 0;
  let pages = 1;
  while (page <= pages && timeLeft(deadline) > 6_000) {
    const body = await authed(`${API_BASE}/ticket/api/user-tickets/{uid}?dateFrom=&dateTo=&search=&status=&page=${page}&limit=100`);
    const rows = (body.data || []).map(mapTicket).filter(Boolean) as Record<string, unknown>[];
    saved += await upsertMany("unitee_tickets", TICKET_COLUMNS, ["ticket_id"], rows, "synced_at = NOW()");
    pages = Number(body.pagination?.pages || 1);
    page++;
  }
  return { saved, complete: page > pages };
}

const WALLET_COLUMNS: Record<string, string> = {
  txn_id: "text", line_no: "integer", kind: "text", order_id: "text", amount_signed: "numeric",
  occurred_at: "timestamptz", raw_type: "text"
};

/** Wallet history lives in Unitee's Firestore, read in time order from the last saved point. */
export async function syncUniteeWallet(deadline: Deadline) {
  const s = await getUniteeSession();
  const parent = `projects/${FIREBASE_PROJECT}/databases/(default)/documents/users/${s.uid}/wallet/walletDetails`;
  let cursor = await getState<{ ts: string; name: string }>("unitee_wallet_cursor");
  let saved = 0;
  let complete = false;
  while (timeLeft(deadline) > 6_000) {
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId: "transactions" }],
      orderBy: [
        { field: { fieldPath: "timestamp" }, direction: "ASCENDING" },
        { field: { fieldPath: "__name__" }, direction: "ASCENDING" }
      ],
      limit: 300
    };
    if (cursor) {
      structuredQuery.startAt = { before: false, values: [{ timestampValue: cursor.ts }, { referenceValue: cursor.name }] };
    }
    const results: any[] = await authed(`https://firestore.googleapis.com/v1/${parent}:runQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery })
    });
    const docs = results.filter((r) => r.document).map((r) => r.document);
    const lines: WalletLine[] = [];
    for (const d of docs) lines.push(...mapWalletTxn(d.name.split("/").pop(), fsFields(d.fields)));
    saved += await upsertMany("unitee_wallet_lines", WALLET_COLUMNS, ["txn_id", "line_no"], lines);
    if (docs.length) {
      const last = docs[docs.length - 1];
      cursor = { ts: last.fields?.timestamp?.timestampValue, name: last.name };
      if (cursor.ts) await setState("unitee_wallet_cursor", cursor);
    }
    if (docs.length < 300 || !cursor?.ts) { complete = true; break; }
  }
  return { saved, complete };
}
