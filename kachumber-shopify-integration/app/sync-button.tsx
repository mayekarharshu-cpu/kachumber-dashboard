'use client';
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function SyncButton() {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const router = useRouter();
  async function sync() {
    setBusy(true); setMessage("");
    const res = await fetch("/api/shopify/sync",{method:"POST"});
    const data = await res.json();
    setBusy(false);
    if (!res.ok) { setMessage(data.error || "Sync failed"); return; }
    setMessage(`Synced ${data.synced} orders`);
    router.refresh();
  }
  return <div className="syncControl"><button onClick={sync} disabled={busy}>{busy ? "Syncing…" : "Sync Shopify orders"}</button>{message && <span className="muted">{message}</span>}</div>;
}
