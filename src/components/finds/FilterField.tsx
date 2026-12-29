"use client";

import { FilterIcon } from "../icons";
import { color, font } from "@/lib/tokens";

/** Narrows the finds or events already on the page as you type. It never starts a search; the "Find new" buttons do. */
export function FilterField({ value, onChange, items, by, style }: { value: string; onChange: (v: string) => void; items: string; /** What it matches on, for screen readers. */ by: string; style?: React.CSSProperties }) {
  return (
    <div className="focus-box" style={{ display: "flex", alignItems: "center", gap: 10, background: color.surface, borderRadius: 999, padding: "0 16px", minWidth: 0, ...style }}>
      <FilterIcon />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Filter these ${items}`}
        aria-label={`Filter these ${items} by ${by}`}
        style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: color.ink, fontSize: font.base }}
      />
    </div>
  );
}
