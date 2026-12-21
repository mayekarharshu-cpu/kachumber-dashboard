import { ensureSchema, logSync } from "./db";
import { syncShopifyOrders } from "./shopify";
import { syncUniteeActive, syncUniteeSweep, syncUniteeTickets, syncUniteeWallet } from "./unitee";

type StepResult = { ok: boolean; complete: boolean; detail: unknown };

const STEPS: [string, (deadline: number) => Promise<{ complete: boolean }>][] = [
  ["shopify", (d) => syncShopifyOrders(d)],
  ["unitee_active", syncUniteeActive],
  ["unitee_tickets", syncUniteeTickets],
  ["unitee_wallet", syncUniteeWallet],
  // Last: walks all ~12k orders over several runs to catch status changes on old orders.
  ["unitee_all_orders", syncUniteeSweep]
];

/**
 * Runs every sync step inside one time budget. A step that runs out of time
 * saves where it got to, and `more` tells the caller another run is useful.
 */
export async function runSync(budgetMs = 50_000) {
  await ensureSchema();
  const deadline = Date.now() + budgetMs;
  const results: Record<string, StepResult> = {};
  for (const [name, fn] of STEPS) {
    if (deadline - Date.now() < 7_000) { results[name] = { ok: true, complete: false, detail: "skipped: out of time" }; continue; }
    const started = new Date();
    try {
      const r = await fn(deadline);
      results[name] = { ok: true, complete: r.complete, detail: r };
      await logSync(name, started, true, r);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      results[name] = { ok: false, complete: false, detail: message };
      await logSync(name, started, false, { error: message }).catch(() => {});
    }
  }
  const more = Object.values(results).some((r) => r.ok && !r.complete);
  const ok = Object.values(results).every((r) => r.ok);
  return { ok, more, results };
}
