import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

/** Walkthrough 12-22 (#2349). */
describe("walkthrough 12-22", () => {
  it("a failed resume upload keeps its reason on the page, like the LinkedIn PDF does", () => {
    // Seen: the message left after 4 seconds and the page looked as if nothing was uploaded.
    expect(read("./Materials.tsx")).toContain('{resumeErr && <span role="alert"');
    const upload = read("./store.tsx").split("async uploadResume")[1].split("async deleteResume")[0];
    expect(upload).toContain("throw new Error(errorMessage(e))");
    expect(upload).not.toContain("fail(e)");
  });

  it("the stage chips have room for Auto-applying on one line", () => {
    const stage = read("./finds/Drawer.tsx").split(">Stage</Label>")[1];
    expect(stage.slice(0, 160)).toContain("repeat(3,1fr)");
    // 95 px of text in 103 px: it wrapped at the hyphen until told not to (checked on staging).
    expect(stage.slice(0, 1200)).toContain('padding: 0, whiteSpace: "nowrap"');
  });

  it("the Events page is wide enough for its table", () => {
    const min = Number(/minWidth: (\d+)/.exec(read("./events/EventsBoard.tsx").split('aria-label="Events"')[1])![1]);
    const wide = Number(/--w-wide: (\d+)px/.exec(read("../app/globals.css"))![1]);
    expect(read("./Events.tsx")).toContain('maxWidth: "var(--w-wide)"');
    expect(wide).toBeGreaterThan(min + 64);
  });

  it("the open page's tab is brought into the phone tab row", () => {
    expect(read("./Profile.tsx")).toContain(`row.current?.querySelector<HTMLElement>('[aria-selected="true"]')`);
  });
});
