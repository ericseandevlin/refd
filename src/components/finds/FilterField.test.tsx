import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { kinds } from "@/lib/kinds";
import { FilterField } from "./FilterField";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

/** Typing in the field narrows the list; the button starts a search. Side by side as two "Search" controls, they read as one. */
describe("filtering the board and finding new jobs", () => {
  it("calls the field a filter, never a search", () => {
    const html = renderToStaticMarkup(<FilterField value="" onChange={() => {}} items={kinds.job.board.items} by="company, role, location or notes" />);
    expect(html).toContain('placeholder="Filter these jobs"');
    expect(html).toContain('aria-label="Filter these jobs by company, role, location or notes"');
    expect(html).not.toMatch(/search/i);
  });

  it("names the rows for each kind of board", () => {
    expect(kinds.rfp.board.items).toBe("opportunities");
  });

  it("keeps the field in the list's toolbars, out of the header with the button", () => {
    const finds = read("../Finds.tsx");
    const body = finds.indexOf('className="board-body"');
    expect(finds.indexOf("<SearchNowButton")).toBeLessThan(body);
    expect(finds.indexOf("<FilterField")).toBeGreaterThan(body);
    expect(finds.split("<FilterField").length - 1).toBe(2);
  });

  it("does the same on Events: the list's bar only filters, and the button sits above it", () => {
    const board = read("../events/EventsBoard.tsx");
    expect(board).toContain('items="events" by="name, host or place"');
    expect(board).not.toMatch(/Search events|Search now|onSearch/);
    const page = read("../Events.tsx");
    expect(page.indexOf('"Find new events"}')).toBeGreaterThan(0);
    expect(page.indexOf('"Find new events"}')).toBeLessThan(page.indexOf("<EventsBoard"));
  });

  it("says what the button does without a hover, on a phone too", () => {
    const button = read("./SearchNowButton.tsx");
    expect(button).toContain("const label = `Find new ${kindOf(state.profile.kind).board.items}`;");
    expect(button).toContain('<span>{running ? "Searching…" : label}</span>');
    expect(button).toContain('"Look for new roles now"');
  });
});
