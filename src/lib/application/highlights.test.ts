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

  it("takes the latest title from the titles under an employer heading, not the company (#2859)", () => {
    const md = [
      "# A",
      "## Experience",
      "### Acme Corp | Jan 2018 – Present",
      "#### Senior Product Designer | Jan 2021 – Present",
      "- Led things",
      "#### Product Designer | Jan 2018 – Dec 2020",
      "- Did things",
      "## Education",
      "### BFA, RISD | 2010 – 2014",
    ].join("\n");
    const rs = rolesOf(md);
    expect(rs.map((r) => [r.title, !!r.employer])).toEqual([
      ["Acme Corp", true],
      ["Senior Product Designer", false],
      ["Product Designer", false],
    ]);
    const shape = careerShape(md, 2026 * 12 + 11);
    expect(shape.latestTitle).toBe("Senior Product Designer");
    // The employer's dates still count toward the career; the degree's do not.
    expect(shape.years).toBe(9);
    // A designer applying to a design job is a direct match, not a field change.
    expect(suggestHighlights(md, "Senior Product Designer", rows(5)).suggested).toBe(false);
  });

  it("leaves degrees out: a recent MBA is not the latest title (#2859)", () => {
    const md = ["# A", "## Experience", "### Designer, Acme | Jan 2015 – Dec 2024", "## Education", "### MBA, Wharton | 2024 – 2026", "### Certifications", "#### PMP | 2025 – 2025"].join("\n");
    expect(rolesOf(md).map((r) => r.title)).toEqual(["Designer"]);
    expect(careerShape(md, 2026 * 12 + 11).latestTitle).toBe("Designer");
  });

  it("keeps a role heading with no titles under it as a title (#2859)", () => {
    const md = ["# A", "## Experience", "### Designer, Acme | Jan 2020 – Present", "- x", "## Skills", "### Tools", "- Figma"].join("\n");
    expect(rolesOf(md).map((r) => !!r.employer)).toEqual([false, false]);
  });

  it("sees a gap right before the current role (#2860)", () => {
    const md = ["# A", "## Experience", "### Product Designer, Beta | Jan 2024 – Present", "### Product Designer, Acme | Jan 2015 – Dec 2022"].join("\n");
    expect(careerShape(md, 2026 * 12 + 12).gap).toBe(true);
  });

  it("does not count a gap another role covers (#2860)", () => {
    const md = [
      "# A",
      "## Experience",
      "### Designer, Big | Jan 2015 – Present",
      "### Advisor, Side | Jan 2024 – Dec 2024",
      "### Mentor, Club | Jan 2022 – Dec 2022",
    ].join("\n");
    expect(careerShape(md, 2026 * 12 + 12).gap).toBe(false);
  });

  it("leaves out an old gap and one of nine months or less (#2860)", () => {
    const old = ["# A", "## Experience", "### Designer, B | Jan 2012 – Present", "### Designer, A | Jan 2008 – Dec 2010"].join("\n");
    expect(careerShape(old, 2026 * 12 + 12).gap).toBe(false);
    const short = ["# A", "## Experience", "### Designer, B | Sep 2023 – Present", "### Designer, A | Jan 2015 – Dec 2022"].join("\n");
    expect(careerShape(short, 2026 * 12 + 12).gap).toBe(false);
  });

  it("counts both end months: a Jan to Dec job is a full year, and nine empty months are not over nine (#2867)", () => {
    const year = ["# A", "## Experience", "### Designer, Beta | Jan 2025 – Present", "### Designer, Acme | Jan 2024 – Dec 2024"].join("\n");
    expect(careerShape(year, 2026 * 12 + 12).shortStints).toBe(false);
    const eleven = ["# A", "## Experience", "### Designer, Beta | Jan 2025 – Present", "### Designer, Acme | Feb 2024 – Dec 2024"].join("\n");
    expect(careerShape(eleven, 2026 * 12 + 12).shortStints).toBe(true);
    const nine = ["# A", "## Experience", "### Designer, B | Oct 2023 – Present", "### Designer, A | Jan 2015 – Dec 2022"].join("\n");
    expect(careerShape(nine, 2026 * 12 + 12).gap).toBe(false);
    const ten = ["# A", "## Experience", "### Designer, B | Nov 2023 – Present", "### Designer, A | Jan 2015 – Dec 2022"].join("\n");
    expect(careerShape(ten, 2026 * 12 + 12).gap).toBe(true);
  });

  it("counts today with months 1 to 12, as the resume's dates do (#2860)", () => {
    const md = ["# A", "## Experience", "### Designer, Acme | Jan 2020 – Present"].join("\n");
    const d = new Date();
    const today = d.getFullYear() * 12 + d.getMonth() + 1;
    expect(careerShape(md).years).toBe(careerShape(md, today).years);
    expect(careerShape(md).years).toBe(Math.round((today - (2020 * 12 + 1)) / 12));
  });

  it("reads a promotion inside one company as one stint, not a short job (#2863)", () => {
    const promoted = ["# A", "## Experience", "### Acme | Jan 2024 – Present", "#### Senior Designer | Dec 2024 – Present", "#### Designer | Jan 2024 – Nov 2024"].join("\n");
    expect(careerShape(promoted, 2026 * 12 + 12).shortStints).toBe(false);
    // The heading has no dates: its titles together are the stint.
    const undated = ["# A", "## Experience", "### Acme", "#### Senior Designer | Dec 2024 – Dec 2025", "#### Designer | Jan 2024 – Nov 2024"].join("\n");
    expect(careerShape(undated, 2026 * 12 + 12).shortStints).toBe(false);
    // A short job at one employer is still short, titles or not.
    const short = ["# A", "## Experience", "### Beta | Jan 2025 – Present", "#### Designer | Jan 2025 – Present", "### Acme | Feb 2024 – Nov 2024", "#### Lead | Jun 2024 – Nov 2024", "#### Designer | Feb 2024 – May 2024"].join("\n");
    expect(careerShape(short, 2026 * 12 + 12).shortStints).toBe(true);
    // Same field, different work, three years at one company: nothing calls for Highlights.
    expect(suggestHighlights(promoted.replace("Senior Designer", "Senior Product Designer"), "Product Manager", rows(5)).suggested).toBe(false);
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

  it("reads 'Sr.', 'Jr.', 'Snr' and 'Intern' as rank, not shared work (#3007)", () => {
    expect(differentField("Sr. Product Designer", "Sr. Software Engineer")).toBe(true);
    expect(differentField("Jr. Designer", "Jr. Accountant")).toBe(true);
    expect(differentField("Snr Designer", "Snr Engineer")).toBe(true);
    expect(differentField("Asst. Designer", "Asst. Accountant")).toBe(true);
    expect(differentField("Intern, Design", "Intern, Finance")).toBe(true);
    expect(sameKindOfJob("Sr. Product Designer", "Product Designer")).toBe(true);
    // Only a trailing dot goes: a tool name keeps its own.
    expect(differentField("Node.js Developer", "Node.js Engineer")).toBe(false);
  });

  it("reads 'and', 'the' and 'for' as filler, not shared work (#3008)", () => {
    expect(differentField("Head of Design and Research", "VP of Sales and Marketing")).toBe(true);
    expect(differentField("Designer for the Web", "Accountant for the Firm")).toBe(true);
    expect(differentField("Engineer with Data", "Engineer from Data")).toBe(false);
    expect(sameKindOfJob("Head of Design and Research", "Design Research Lead")).toBe(true);
  });

  it("reads work mode and schedule in a posting title as how the job is held, not shared work (#3009)", () => {
    expect(differentField("Product Designer - Remote", "Software Engineer - Remote")).toBe(true);
    expect(differentField("Senior Product Designer (Hybrid)", "Accountant (Hybrid)")).toBe(true);
    expect(differentField("Product Designer (Full-time)", "Software Engineer (Full-time)")).toBe(true);
    expect(differentField("Product Designer (Full Time)", "Software Engineer (Full Time)")).toBe(true);
    expect(differentField("Designer - Part-time", "Engineer - Part-time")).toBe(true);
    expect(differentField("Designer (Temporary)", "Engineer (Temporary)")).toBe(true);
    expect(differentField("Senior Designer - Onsite", "Accountant - On-site")).toBe(true);
    expect(sameKindOfJob("Product Designer", "Senior Product Designer - Remote")).toBe(true);
    // A word that is the work stays: an office manager's office is the job.
    expect(differentField("Office Manager", "Office Coordinator")).toBe(false);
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
