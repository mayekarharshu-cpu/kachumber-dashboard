'use client';
import { useState } from "react";
import { useRouter } from "next/navigation";

type Step = { ok: boolean; complete: boolean; detail: unknown };
type SyncResponse = { ok: boolean; more: boolean; results: Record<string, Step>; error?: string };

const MAX_ROUNDS = 40; // ~12k Unitee orders at 200 per page needs a few rounds the first time

export default function SyncButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();

  async function sync() {
    setBusy(true);
    setMessage("Syncing…");
    let failures: string[] = [];
    try {
      for (let round = 1; round <= MAX_ROUNDS; round++) {
        const res = await fetch("/api/sync", { method: "POST" });
        const data: SyncResponse = await res.json().catch(() => ({ ok: false, more: false, results: {}, error: `HTTP ${res.status}` }));
        if (!res.ok && !data.results) { setMessage(data.error || "Sync failed"); return; }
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
    <button onClick={sync} disabled={busy}>{busy ? "Syncing…" : "Sync Shopify + Unitee"}</button>
    {message && <span className="muted" role="status">{message}</span>}
  </div>;
}
