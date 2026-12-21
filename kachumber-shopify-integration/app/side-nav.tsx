'use client';
import { useEffect, useState } from "react";

const ITEMS = [
  { id: "overview", label: "Overview", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { id: "operations", label: "Operations", icon: "M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 18l10 5 10-5" },
  { id: "tickets", label: "Tickets", icon: "M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6zM13 5v14" },
  { id: "orders", label: "Orders", icon: "M4 7h16l-1.5 13h-13zM8 7a4 4 0 0 1 8 0" },
  { id: "finance", label: "Finance", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { id: "sync", label: "Sync status", icon: "M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3M18 3v4h-4M6 21v-4h4" }
];

/** Sidebar on wide screens, a scrolling tab bar on narrow ones. Links jump to page sections. */
export default function SideNav() {
  const [active, setActive] = useState("overview");

  useEffect(() => {
    const els = ITEMS.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.id);
    }, { rootMargin: "-20% 0px -70% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  return <aside className="side">
    <div className="logo">KACHUMBER<sup>®</sup></div>
    <nav aria-label="Sections">
      {ITEMS.map((i) => <a key={i.id} href={`#${i.id}`} className={active === i.id ? "active" : undefined}
        aria-current={active === i.id ? "location" : undefined} onClick={() => setActive(i.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={i.icon} /></svg>{i.label}
      </a>)}
    </nav>
    <form action="/api/auth/logout" method="post" className="sideFoot"><button className="linkButton">Log out</button></form>
  </aside>;
}
