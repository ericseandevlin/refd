"use client";

import { FilterIcon } from "../icons";
import { color, font } from "@/lib/tokens";

/** Narrows the finds already on the board as you type. It never starts a search; that is SearchNowButton. */
export function FilterField({ value, onChange, items, style }: { value: string; onChange: (v: string) => void; items: string; style?: React.CSSProperties }) {
  return (
    <div className="focus-box" style={{ display: "flex", alignItems: "center", gap: 10, background: color.surface, borderRadius: 999, padding: "0 16px", minWidth: 0, ...style }}>
      <FilterIcon />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Filter these ${items}`}
        aria-label={`Filter these ${items} by company, role, location or notes`}
        style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: color.ink, fontSize: font.base }}
      />
    </div>
  );
}
