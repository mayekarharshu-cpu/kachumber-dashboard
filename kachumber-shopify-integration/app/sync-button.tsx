'use client';
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Step = { ok: boolean; complete: boolean; detail: unknown };
type SyncResponse = { ok: boolean; more: boolean; busy?: boolean; results: Record<string, Step>; error?: string };

const MAX_ROUNDS = 40; // ~12k Unitee orders at 200 per page needs a few rounds the first time
const AUTO_SYNC_AFTER_MS = 10 * 60_000; // opening the dashboard syncs if data is older than this

export default function SyncButton({ lastSyncAt }: { lastSyncAt: string | null }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const autoStarted = useRef(false);

  useEffect(() => {
    if (autoStarted.current) return;
    autoStarted.current = true;
    const age = lastSyncAt ? Date.now() - new Date(lastSyncAt).getTime() : Infinity;
    if (age > AUTO_SYNC_AFTER_MS) void sync("Refreshing…");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function sync(label = "Syncing…") {
    setBusy(true);
    setMessage(label);
    let failures: string[] = [];
    try {
      for (let round = 1; round <= MAX_ROUNDS; round++) {
        const res = await fetch("/api/sync", { method: "POST" });
        const data: SyncResponse = await res.json().catch(() => ({ ok: false, more: false, results: {}, error: `HTTP ${res.status}` }));
        if (!res.ok && !data.results) { setMessage(data.error || "Sync failed"); return; }
        if (data.busy) {
          // Another sync (timer or another tab) is running; show its result when it's done.
          setMessage("A sync is already running…");
          setTimeout(() => { router.refresh(); setMessage(""); }, 30_000);
          return;
        }
        failures = Object.entries(data.results || {})
          .filter(([, r]) => !r.ok)
          .map(([name, r]) => `${name}: ${String(r.detail)}`);
        router.refresh();
        if (!data.more || failures.length) break;
        setMessage(`Still catching up… round ${round} done`);
      }
      setMessage(failures.length ? `Finished with errors: ${failures.join(" · ")}` : "Up to date");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setBusy(false);
    }
  }

  return <div className="syncControl">
    <button onClick={() => sync()} disabled={busy}>{busy ? "Syncing…" : "Sync Shopify + Unitee"}</button>
    {message && <span className="muted" role="status">{message}</span>}
  </div>;
}
