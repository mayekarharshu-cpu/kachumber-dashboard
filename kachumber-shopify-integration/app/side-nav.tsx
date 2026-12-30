'use client';
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "Overview", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/orders", label: "Orders", icon: "M4 7h16l-1.5 13h-13zM8 7a4 4 0 0 1 8 0" },
  { href: "/pickup", label: "Pickup pending", icon: "M3 7h11v10H3zM14 10h4l3 3v4h-7M6.5 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 20a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z" },
  { href: "/products", label: "Products", icon: "M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a3 3 0 0 1-6 0z" },
  { href: "/ad-creatives", label: "Ad creatives", icon: "M12 3 3 8l9 5 9-5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" },
  { href: "/operations", label: "Operations", icon: "M12 3 2 8l10 5 10-5zM2 13l10 5 10-5M2 18l10 5 10-5" },
  { href: "/tickets", label: "Tickets", icon: "M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6zM13 5v14" },
  { href: "/finance", label: "Finance", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/sync", label: "Sync status", icon: "M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3M18 3v4h-4M6 21v-4h4" }
];

/** Sidebar on wide screens, a scrolling tab bar on narrow ones. */
export default function SideNav() {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  return <aside className="side">
    <Link href="/" className="logo">KACHUMBER<sup>®</sup></Link>
    <nav aria-label="Pages">
      {ITEMS.map((i) => <Link key={i.href} href={i.href} className={isActive(i.href) ? "active" : undefined}
        aria-current={isActive(i.href) ? "page" : undefined}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={i.icon} /></svg>{i.label}
      </Link>)}
    </nav>
    <form action="/api/auth/logout" method="post" className="sideFoot"><button className="linkButton">Log out</button></form>
  </aside>;
}
