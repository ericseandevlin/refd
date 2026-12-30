/**
 * The links a resume read returns, checked against the resume's own text (#2456). The model reads a link that a PDF
 * wraps over two lines ("github.com/dokafo" then "r-example") and may drop a letter, so a dead link reached Other links.
 * A link the text holds stays as is. One it doesn't is swapped for the address the text has on the same site, with a
 * line break inside it joined, when that is within two letters of it. Anything else stays as the model read it.
 */

const bare = (u: string) => u.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[/.,;:)]+$/, "");
const hostOf = (u: string) => bare(u).split("/")[0].toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Edit distance, stopped early once it passes max. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...row) > max) return false;
    prev = row;
  }
  return prev[b.length] <= max;
}

/** Addresses on a host as the text writes them: on one line, and joined with the next line's first word when it wraps. */
function addressesOn(text: string, host: string): string[] {
  // The whole host only: "janeokafor.desig" is not on "janeokafor.design", nor "jane.design" on "jane.design.co" (#2811).
  const re = new RegExp(`(?<![\\w.@-])(?:https?://)?(?:www\\.)?${escape(host)}(?![\\w-]|\\.[a-z0-9])(/[^\\s]*)?(?:[ \\t]*\\r?\\n[ \\t]*([^\\s]+))?`, "gi");
  const out: string[] = [];
  for (const m of text.matchAll(re)) {
    const one = bare(`${host}${m[1] ?? ""}`);
    out.push(one);
    // Joined from the text as written: "linkedin.com/in/" then "janedoe" keeps its slash (#2877).
    if (m[2] && m[1]) out.push(bare(`${host}${m[1]}${m[2]}`));
  }
  return out;
}

/** Web addresses' hosts in the text, without email domains: "janeokafor.design", "github.com". */
const hostsIn = (text: string) =>
  [...new Set([...text.matchAll(/(?<![\w.@-])(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?![\w@-])/gi)].map((m) => m[1].toLowerCase()))];

export function checkLinks(links: string[], text: string): string[] {
  return links.map((link) => {
    const b = bare(link).toLowerCase();
    const host = hostOf(link);
    if (!b || !host) return link;
    let found = addressesOn(text, host);
    // The model misread the host itself ("janeokafr.design" for "janeokafor.design"): the addresses on any host in the text
    // within two letters of it are the ones to compare (#2811).
    if (!found.length) found = hostsIn(text).filter((h) => within(h, host, 2)).flatMap((h) => addressesOn(text, h));
    if (found.some((a) => a.toLowerCase() === b)) return link;
    const near = found.filter((a) => a.toLowerCase() !== host && within(a.toLowerCase(), b, 2));
    if (!near.length) return link;
    // The closest, and of two as close, the longer: the joined address is the whole link.
    const dist = (a: string) => (within(a.toLowerCase(), b, 0) ? 0 : within(a.toLowerCase(), b, 1) ? 1 : 2);
    const best = near.sort((x, y) => dist(x) - dist(y) || y.length - x.length)[0];
    return /^https?:\/\//i.test(link.trim()) ? `https://${best}` : best;
  });
}
