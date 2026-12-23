'use client';
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Step = { ok: boolean; complete: boolean; detail: unknown };
type SyncResponse = { ok: boolean; more: boolean; busy?: boolean; results: Record<string, Step>; error?: string };

const MAX_ROUNDS = 40; // ~12k Unitee orders at 200 per page needs a few rounds the first time
// The GitHub timer syncs every 30 min, so opening the dashboard only syncs when
// that timer has fallen behind (a sync while browsing slows the pages down).
const AUTO_SYNC_AFTER_MS = 45 * 60_000;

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

  const failed = message.startsWith("Finished with errors") || message === "Sync failed" || /^HTTP|error/i.test(message);
  const tone = busy ? "busy" : failed ? "bad" : "ok";
  const ago = lastSyncAt ? Math.round((Date.now() - new Date(lastSyncAt).getTime()) / 60_000) : null;
  const idleText = ago === null ? "Never synced" : ago < 45 ? "Up to date" : `Synced ${ago < 120 ? `${ago} min` : `${Math.round(ago / 60)} h`} ago`;
  const statusText = busy ? message || "Syncing…" : failed ? "Sync error" : message && message !== "Up to date" ? message : idleText;

  return <div className="syncWrap">
    <div className="syncPill">
      <button onClick={() => sync()} disabled={busy} className="syncButton">
        <svg viewBox="0 0 24 24" aria-hidden="true" className={busy ? "spin" : undefined}><path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3M18 3v4h-4M6 21v-4h4" /></svg>
        Sync Shopify + Unitee
      </button>
      <span className={`syncStatus ${tone}`} role="status"><span className="syncDot" aria-hidden="true" />{statusText}</span>
    </div>
    {failed && <p className="syncError" role="alert">{message}</p>}
  </div>;
}
