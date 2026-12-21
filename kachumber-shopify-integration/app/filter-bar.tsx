'use client';
import { useRouter, usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * GET form for search + filters. Dropdowns apply as soon as they change; the
 * search box applies on Enter or the Search button. Paging resets to page 1.
 */
export default function FilterBar({ children, hasFilters }: { children: ReactNode; hasFilters: boolean }) {
  const router = useRouter();
  const pathname = usePathname();

  function apply(form: HTMLFormElement) {
    // Each field drops out of the URL when it's empty or at its own default.
    const params = new URLSearchParams();
    for (const el of Array.from(form.elements) as (HTMLInputElement | HTMLSelectElement)[]) {
      if (!el.name) continue;
      const v = String(el.value).trim();
      if (v && v !== (el.dataset.default ?? "")) params.set(el.name, v);
    }
    params.delete("page");
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return <form className="filters" role="search"
    onSubmit={(e) => { e.preventDefault(); apply(e.currentTarget); }}
    onChange={(e) => { if ((e.target as HTMLElement).tagName === "SELECT") apply(e.currentTarget); }}>
    {children}
    <button type="submit" className="filterButton">Search</button>
    {hasFilters && <a className="clearLink" href={pathname}>Clear</a>}
  </form>;
}
