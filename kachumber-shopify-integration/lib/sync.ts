import { ensureSchema, logSync, getState, query, refreshFacts } from "./db";
import { syncShopifyOrders } from "./shopify";
import { syncUniteeActive, syncUniteeSweep, syncUniteeTickets, syncUniteeWallet, ORDER_FIELDS_VERSION } from "./unitee";

type StepResult = { ok: boolean; complete: boolean; detail: unknown };
type Step = { name: string; run: (deadline: number) => Promise<{ complete: boolean }>; due?: () => Promise<boolean> };

// The full pass re-reads all ~14k Unitee orders (~70 requests). Syncs run every
// 30 minutes, so the full pass only starts once a day; once started, later runs
// finish it. Everything else is a handful of requests per run.
const FULL_PASS_EVERY_HOURS = 20;

async function fullPassDue() {
  const inProgress = await getState<{ cursor: string | null }>("unitee_sweep");
  if (inProgress?.cursor) return true;
  const last = await getState<{ at: string; fieldsVersion?: number }>("unitee_sweep_last_complete");
  if ((last?.fieldsVersion ?? 1) < ORDER_FIELDS_VERSION) return true; // new fields to fill in on old orders
  return !last?.at || Date.now() - new Date(last.at).getTime() > FULL_PASS_EVERY_HOURS * 3_600_000;
}

const STEPS: Step[] = [
  { name: "shopify", run: (d) => syncShopifyOrders(d) },
  { name: "unitee_active", run: syncUniteeActive },
  { name: "unitee_tickets", run: syncUniteeTickets },
  { name: "unitee_wallet", run: syncUniteeWallet },
  // Last: walks every order to catch status changes on old ones.
  { name: "unitee_all_orders", run: syncUniteeSweep, due: fullPassDue }
];

const LOCK_SECONDS = 75; // longer than one run (maxDuration 60s)
// Time kept back at the end of a run for rebuilding the saved copies the pages read. Without
// it a slow run used its whole budget, the server stopped it at 60 s, and pages showed old data.
const REFRESH_RESERVE_MS = 12_000;

/** Only one sync at a time (timer, dashboard auto-sync and the button can overlap). */
async function takeLock() {
  const r = await query(
    `INSERT INTO sync_state (key, value, updated_at) VALUES ('sync_lock', 'true'::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET updated_at = NOW()
       WHERE sync_state.updated_at < NOW() - ($1 * INTERVAL '1 second')
     RETURNING key`,
    [LOCK_SECONDS]
  );
  return r.rows.length > 0;
}

async function releaseLock() {
  await query("UPDATE sync_state SET updated_at = NOW() - INTERVAL '1 day' WHERE key = 'sync_lock'");
}

/**
 * Runs every sync step inside one time budget. A step that runs out of time
 * saves where it got to, and `more` tells the caller another run is useful.
 */
export async function runSync(budgetMs = 50_000) {
  await ensureSchema();
  if (!(await takeLock())) return { ok: true, more: false, busy: true, results: {} as Record<string, StepResult> };
  try {
    const deadline = Date.now() + budgetMs - REFRESH_RESERVE_MS;
    const results: Record<string, StepResult> = {};
    for (const step of STEPS) {
      if (deadline - Date.now() < 7_000) { results[step.name] = { ok: true, complete: false, detail: "skipped: out of time" }; continue; }
      if (step.due && !(await step.due())) { results[step.name] = { ok: true, complete: true, detail: "not due" }; continue; }
      const started = new Date();
      try {
        const r = await step.run(deadline);
        results[step.name] = { ok: true, complete: r.complete, detail: r };
        await logSync(step.name, started, true, r);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        results[step.name] = { ok: false, complete: false, detail: message };
        await logSync(step.name, started, false, { error: message }).catch(() => {});
      }
    }
    // The pages read saved copies of the order data; bring them up to date.
    const started = new Date();
    try {
      await refreshFacts();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      results.refresh = { ok: false, complete: true, detail: message };
      await logSync("refresh", started, false, { error: message }).catch(() => {});
    }
    const more = Object.values(results).some((r) => r.ok && !r.complete);
    const ok = Object.values(results).every((r) => r.ok);
    return { ok, more, busy: false, results };
  } finally {
    await releaseLock().catch(() => {});
  }
}
