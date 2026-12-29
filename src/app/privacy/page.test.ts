import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const exported = readFileSync(new URL("../api/export/route.ts", import.meta.url), "utf8");

/** The page must name what is stored (walkthrough 12-22, #2349). */
describe("privacy page", () => {
  it("names the password hash, the interview, current pay and the form answers", () => {
    for (const t of ["If you set a password", "Your interview answers, and the facts", "Your current pay, if you enter it", "What you save for application forms"]) expect(page).toContain(t);
  });

  it("says which private facts stay out of drafts, and that saved form answers reach the AI", () => {
    // The five profile answers go into every draft's brief (kinds brief in run.ts), so only the interview's private facts stay out.
    for (const t of ["Private facts from the interview are never used in writing", "Your answers to the five profile questions can be", "your saved form answers"]) expect(page).toContain(t);
    expect(page).not.toContain("they are never used in writing");
  });

  it("sends nobody to a summary no menu links to", () => {
    expect(page).not.toContain("You can see it under Search profile");
  });

  it("lists what the export holds", () => {
    for (const key of ["facts", "interview", "applications"]) expect(exported).toContain(`    ${key},`);
    expect(page).toContain("the interview, a list of your applications");
  });
});
