"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

interface Item {
  type: string;
  label: string;
  sub?: string;
  href: string;
}

/** Ctrl+K / ⌘K: jump to any page, campaign, product, keyword or search term. */
export function CommandPalette({ pages }: { pages: [string, string][] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Item[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
    else {
      setQ("");
      setHits([]);
    }
  }, [open]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d: { hits?: Item[] }) => setHits(d.hits ?? []))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const pageItems: Item[] = pages.filter(([, label]) => !needle || label.toLowerCase().includes(needle)).map(([href, label]) => ({ type: "Page", label, href }));
    return [...pageItems, ...hits];
  }, [q, hits, pages]);

  useEffect(() => setActive(0), [items.length]);

  const go = (it: Item | undefined) => {
    if (!it) return;
    setOpen(false);
    router.push(it.href);
  };

  return (
    <>
      <button className="search-trigger" onClick={() => setOpen(true)} aria-label="Search (Ctrl+K)">
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      {open && (
        <div className="palette-backdrop" onClick={() => setOpen(false)}>
          <div className="palette" role="dialog" aria-label="Search" onClick={(e) => e.stopPropagation()}>
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search pages, campaigns, products, keywords, search terms…"
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, items.length - 1)));
                if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
                if (e.key === "Enter") go(items[active]);
              }}
              aria-label="Search"
            />
            <ul role="listbox">
              {items.map((it, i) => (
                <li key={`${it.type}|${it.href}|${it.label}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => go(it)}>
                  <span className="chip">{it.type}</span>
                  <span className="palette-label">{it.label}</span>
                  {it.sub && <span className="muted">{it.sub}</span>}
                </li>
              ))}
              {!items.length && <li className="muted">No matches</li>}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}
