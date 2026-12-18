'use client';
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    const res = await fetch("/api/auth/login", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({password}) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) { setError(data.error || "Login failed"); return; }
    router.push("/");
    router.refresh();
  }
  return <main className="shell"><div className="brand">KACHUMBER / PRIVATE ACCESS</div><section className="hero"><h1>ORDER<br/>CONTROL.</h1><p>Sign in to the Kachumber operations dashboard.</p></section><form onSubmit={submit} className="loginForm"><label className="label" htmlFor="password">Dashboard password</label><input id="password" type="password" value={password} onChange={e=>setPassword(e.target.value)} required /><button disabled={busy}>{busy ? "Checking…" : "Enter dashboard"}</button>{error && <p role="alert">{error}</p>}</form></main>;
}
