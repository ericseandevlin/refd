import { describe, expect, it } from "vitest";
import type { KeywordRow } from "./evidence";
import { backedTop, careerShape, differentField, rolesOf, sameKindOfJob, suggestHighlights } from "./highlights";

/** A keyword row the way the review page holds it: with or without the person's own backing line. */
const row = (term: string, backed: boolean, removed = false): KeywordRow => ({ term, support: backed ? { line: `A line that shows ${term}`, from: "resume" } : null, mine: false, removed, used: backed && !removed });

/** A designer turned accountant: the field change Career Highlights exists for (#1326). */
const CHANGER = [
  "# Ada Park",
  "Designer turned accountant",
  "## Experience",
  "### Senior Designer, Acme | NYC | 03/2015 – Present",
  "- Led a design system used by 12 teams",
].join("\n");

/** The same kind of job as the posting: its first bullets already show the proof (#1326). */
const DIRECT = [
  "# Ada Park",
  "## Experience",
  "### Senior Product Designer, Acme | NYC | 03/2015 – Present",
  "- Led a design system used by 12 teams",
].join("\n");

const rows = (backed: number, total = 5) => Array.from({ length: total }, (_, i) => row(`skill ${i}`, i < backed));

describe("career shape from the master resume", () => {
  it("reads roles and dates", () => {
    const rs = rolesOf(CHANGER);
    expect(rs).toHaveLength(1);
    expect(rs[0]!.title).toBe("Senior Designer");
    expect(rs[0]!.at?.s).toBe(2015 * 12 + 3);
  });

  it("counts a career from the first start to the latest end, Present as today", () => {
    const now = 2026 * 12 + 11;
    const shape = careerShape(CHANGER, now);
    expect(shape.years).toBe(Math.round((now - (2015 * 12 + 3)) / 12));
    expect(shape.latestTitle).toBe("Senior Designer");
  });

  it("sees a short recent stint and a recent gap", () => {
    const md = [
      "# A",
      "## Experience",
      "### Designer, BoCo | NYC | 06/2021 – 09/2022",
      "### Designer, Acme | NYC | 01/2025 – 06/2025",
    ].join("\n");
    const shape = careerShape(md, 2026 * 12 + 11);
    expect(shape.shortStints).toBe(true);
    expect(shape.gap).toBe(true);
  });

  it("tells the same job, the same field and a field change apart", () => {
    // Same job: one title's work words all sit in the other's.
    expect(sameKindOfJob("Senior Product Designer", "Lead Product Designer")).toBe(true);
    // Seniority words alone are not the work.
    expect(sameKindOfJob("Senior Lead", "Head of Staff")).toBe(false);
    // Same field, different work: between the two.
    expect(sameKindOfJob("Senior Product Designer", "Product Manager")).toBe(false);
    expect(differentField("Senior Product Designer", "Product Manager")).toBe(false);
    // A field change: no shared word of work.
    expect(differentField("Senior Designer", "Senior Accountant")).toBe(true);
  });
});

describe("the Career Highlights suggestion (#1326)", () => {
  it("suggests for a field change when three of the top skills are backed", () => {
    const a = suggestHighlights(CHANGER, "Senior Accountant", rows(3));
    expect(a.suggested).toBe(true);
    expect(a.why).toContain("Senior Designer");
    expect(a.why).toContain("different field");
  });

  it("does not suggest when fewer than three top skills are backed: the section would be thin", () => {
    expect(suggestHighlights(CHANGER, "Senior Accountant", rows(2)).suggested).toBe(false);
  });

  it("does not suggest when the latest role is already the same kind of job", () => {
    expect(suggestHighlights(DIRECT, "Senior Product Designer", rows(5)).suggested).toBe(false);
  });

  it("does not suggest an early career, even changing fields", () => {
    const early = CHANGER.replace("03/2015", "01/2025");
    expect(suggestHighlights(early, "Senior Accountant", rows(4)).suggested).toBe(false);
  });

  it("suggests a long career in the same field, and says why", () => {
    const long = [
      "# Ada Park",
      "## Experience",
      "### Senior Product Designer, Acme | NYC | 03/2010 – Present",
      "- Led a design system used by 12 teams",
    ].join("\n");
    // Same field, different work, 16 years: the proof is spread across older roles.
    const a = suggestHighlights(long, "Product Manager", rows(4));
    expect(a.suggested).toBe(true);
    expect(a.why).toContain("years of roles");
  });

  it("suggests when recent roles run short, with no title test in the way", () => {
    const md = [
      "# A",
      "## Experience",
      "### Art Director, BigCo | NYC | 01/2019 – 12/2023",
      "### Art Director, Acme | NYC | 01/2025 – 06/2025",
    ].join("\n");
    const a = suggestHighlights(md, "Director of Design", rows(3));
    expect(a.suggested).toBe(true);
    expect(a.why).toContain("short");
  });

  it("stays quiet when nothing about the career calls for it", () => {
    const steady = [
      "# A",
      "## Experience",
      "### Product Designer, Acme | NYC | 03/2018 – Present",
    ].join("\n");
    const a = suggestHighlights(steady, "Product Designer", rows(4));
    expect(a.suggested).toBe(false);
    expect(a.why).toBe("");
  });

  it("counts only the posting's top terms, and removed ones never count", () => {
    const top = [row("top skill", true), row("another", true), row("third", true)];
    const tail = Array.from({ length: 4 }, () => row("tail", false));
    expect(backedTop([...top, ...tail])).toBe(3);
    expect(backedTop([...top, ...tail].map((r, i) => (i === 0 ? { ...r, removed: true } : r)))).toBe(2);
  });
});
