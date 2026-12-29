import type { KeywordRow } from "./evidence";
import { parseDraft, span, type Span } from "./resumeLayout";

/**
 * When to offer Career Highlights (#1326). Eric, 2026-12-21: Highlights is a layout the person picks
 * per application, never the default; Refd suggests it only where it helps, from data it already has:
 * the master resume's roles and titles, and the posting's top keywords with the person's own lines
 * behind them. Everything here is code, so the suggestion is checkable, not a model's mood.
 */

/**
 * One role (or title under an employer) the master resume carries, with its date span when it has one. `employer`
 * marks a company heading with titles under it (#137): its dates count, but its text is a company, not a title (#2859).
 * `sub` marks a title under such a heading: part of that employer's stint, not a stint of its own (#2863).
 */
type Role = { title: string; at: Span | null; employer?: boolean; sub?: boolean };

/** Words that name seniority or shape, not the work: "Senior" alone never makes two titles the same job. */
const TITLE_STOP = new Set(["senior", "junior", "staff", "principal", "lead", "associate", "assistant", "deputy", "head", "chief", "sr", "jr", "ii", "iii", "level", "role", "team", "member", "fulltime", "parttime", "contract", "freelance", "snr", "asst", "intern", "trainee", "apprentice"]);

/** Joining words in a title say nothing about the work: "Head of Design and Research" and "VP of Sales and Marketing" share none (#3008). */
const FILLER = new Set(["and", "the", "for", "with", "from", "into"]);

/**
 * Work mode and schedule words that posting titles carry ("Software Engineer - Remote", "Accountant (Hybrid)"): how the
 * job is held, not the work (#3009). "Full-time" and "On-site" are joined into one word before the split.
 */
const MODE = new Set(["remote", "hybrid", "onsite", "inoffice", "fulltime", "parttime", "temporary", "temp", "permanent", "contractor", "interim"]);

const words = (t: string) =>
  t
    .toLowerCase()
    .replace(/\b(full|part|on|in)[\s-]+(time|site|office)\b/g, "$1$2")
    .split(/[^a-z0-9+#.]+/)
    // A dot ends an abbreviation, not the word: "Sr." is "sr" (#3007). Inner dots stay, as in "node.js".
    .map((w) => w.replace(/\.+$/, ""))
    .filter((w) => w.length >= 3 && !TITLE_STOP.has(w) && !FILLER.has(w) && !MODE.has(w));

/** Two words name the same work when they match, or one carries the other: "design" and "designers". */
const sameWord = (a: string, b: string) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Two titles are the same kind of job when one's work words all sit in the other's: "Senior Product
 * Designer" and "Lead Product Designer". No shared word at all is a field change; something in between
 * ("Senior Product Designer" and "Product Manager") is the same field doing different work.
 */
export function sameKindOfJob(a: string, b: string): boolean {
  const A = words(a);
  const B = words(b);
  if (!A.length || !B.length) return false;
  return (A.every((x) => B.some((y) => sameWord(x, y))) || B.every((y) => A.some((x) => sameWord(x, y)))) && A.some((x) => B.some((y) => sameWord(x, y)));
}

/** True when the two titles share no word of work at all: the posting is a different field (#1326). */
export function differentField(a: string, b: string): boolean {
  const A = words(a);
  const B = words(b);
  return A.length > 0 && B.length > 0 && !A.some((x) => B.some((y) => sameWord(x, y)));
}

/** Sections whose dated lines are schooling, not work (#2859). */
const NOT_WORK = /^(?:education|academic|certifications?|licen[cs]es?|training|courses?|degrees?)\b/i;

/** The roles a master resume carries, newest first as resumes read; titles come from the line, dates from its right. */
export function rolesOf(master: string): Role[] {
  const heads = parseDraft(master).filter((b) => b.t === "role" || b.t === "subrole" || b.t === "section");
  let school = false;
  return heads.flatMap((b, i) => {
    // A degree is not a role: school years made a career look longer, and a recent MBA read as the latest title (#2859).
    if (b.t === "section") return ((school = NOT_WORK.test(b.text)), []);
    if (school) return [];
    const role: Role = { title: b.text.split(",")[0]!.trim(), at: span(b.right) };
    if (b.t === "subrole") return [{ ...role, sub: true }];
    return [heads[i + 1]?.t === "subrole" ? { ...role, employer: true } : role];
  });
}

const MONTH = 12;

/** A career's shape, in the terms the suggestion needs. `years` is null when the resume carries no readable dates. */
export type CareerShape = { years: number | null; latestTitle: string | null; shortStints: boolean; gap: boolean };

/** Read a career's shape from the master resume. `now` is a month count, year * 12 + month. */
export function careerShape(master: string, now = new Date().getFullYear() * MONTH + new Date().getMonth() + 1): CareerShape {
  const roles = rolesOf(master);
  const dated = roles.filter((r) => r.at) as (Role & { at: Span })[];
  // Years run from the first start to the latest end, the way a person counts a career. An open-ended
  // role runs to today, so "Present" never turns a career into an infinite one.
  const ends = dated.map((r) => (r.at.e === Infinity ? now : r.at.e));
  const years = dated.length ? Math.max(0, Math.max(...ends) - Math.min(...dated.map((r) => r.at.s))) / MONTH : null;
  // The latest role is the one that ends last; an open-ended role is "now". Ties read in resume order. An employer
  // heading spans every title under it, so it would always win: only real titles count here (#2859).
  const titled = dated.filter((r) => !r.employer);
  const latest = titled.length ? titled.reduce((a, b) => (b.at.e > a.at.e ? b : a)) : null;
  const latestTitle = latest?.title ?? roles.find((r) => !r.employer)?.title ?? null;
  // A short recent stint: under a year, and it ended within the last four years. A stint is a job at one employer, so
  // a promotion is not a short job: titles under an employer count through its span, or theirs together when the
  // heading has no dates (#2863).
  const stints: Span[] = [];
  let open: { s: number; e: number } | null = null;
  for (const r of roles) {
    if (r.sub && open) {
      if (r.at) open = { s: Math.min(open.s, r.at.s), e: Math.max(open.e, r.at.e) };
      continue;
    }
    if (open && Number.isFinite(open.s)) stints.push({ ...open, from: "", to: "" });
    open = null;
    if (r.employer) open = r.at ? { s: r.at.s, e: r.at.e } : { s: Infinity, e: -Infinity };
    else if (r.at && !r.sub) stints.push(r.at);
  }
  if (open && Number.isFinite(open.s)) stints.push({ ...open, from: "", to: "" });
  // Both ends are whole months, so Jan to Dec is 12 months, not 11 (#2867).
  const shortStints = stints.some((x) => x.e !== Infinity && now - x.e <= 4 * MONTH && x.e - x.s + 1 < MONTH);
  // A recent gap: over nine months with no role at all, between two stretches of work, ending within five years. Roles
  // are merged into the stretches they cover first, so the current role counts and an overlapping role fills a gap (#2860).
  const stretches: { s: number; e: number }[] = [];
  for (const r of [...dated].sort((a, b) => a.at.s - b.at.s)) {
    const e = Math.min(r.at.e, now);
    const last = stretches[stretches.length - 1];
    if (last && r.at.s <= last.e + 1) last.e = Math.max(last.e, e);
    else stretches.push({ s: r.at.s, e });
  }
  // The empty months lie strictly between the two: Dec 2022 to Oct 2023 leaves nine, Jan to Sep (#2867).
  const gap = stretches.some((x, i) => i > 0 && now - stretches[i - 1]!.e <= 5 * MONTH && x.s - stretches[i - 1]!.e - 1 > 9);
  return { years: years === null ? null : Math.round(years), latestTitle, shortStints, gap };
}

/** The one-line case for Highlights, speaking to the person; empty when none of the cases holds. */
export type HighlightsAdvice = { suggested: boolean; why: string };

/** How many of the posting's top skills the person's own lines back. */
export const backedTop = (rows: KeywordRow[], top = 5) => rows.filter((r) => !r.removed).slice(0, top).filter((r) => r.support).length;

/**
 * Suggest the Highlights layout only where it helps (#1326): a field change, a long career, or short
 * recent roles or a gap, and always at least three of the posting's top skills backed by real lines.
 * Never for an early career, and never when the latest role is already the same kind of job as the
 * posting: its first bullets show the proof, and highlights would repeat them.
 */
export function suggestHighlights(master: string, postingTitle: string, rows: KeywordRow[]): HighlightsAdvice {
  const shape = careerShape(master);
  const backed = backedTop(rows);
  const title = shape.latestTitle;
  const directMatch = !!title && !!postingTitle.trim() && sameKindOfJob(title, postingTitle);
  const changingFields = !!title && !!postingTitle.trim() && differentField(title, postingTitle);
  if (backed < 3) return { suggested: false, why: "" };
  if (shape.years !== null && shape.years < 3) return { suggested: false, why: "" };
  if (directMatch) return { suggested: false, why: "" };
  const why = changingFields && shape.latestTitle
    ? `Your latest title (${shape.latestTitle}) is a different field from this posting, and ${backed} of its top skills are backed by your experience. Highlights would put that proof up top.`
    : shape.years !== null && shape.years >= 12
      ? `About ${shape.years} years of roles: your strongest proof is spread across older ones. Highlights would put the best of it up top.`
      : shape.shortStints || shape.gap
        ? "Your recent roles run short or with a gap between them, so the top of Experience is not your strongest work. Highlights would put the proof up top."
        : "";
  return { suggested: !!why, why };
}
