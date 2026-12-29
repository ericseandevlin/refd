import { describe, expect, it } from "vitest";
import { blankNamedNumbers } from "./numberNames";

// The digits left after the names are blanked out: what Recruiter Analysis and the honesty check count as figures.
const digits = (s: string) => blankNamedNumbers(s).match(/\d+(?:[.,]\d+)*/g) ?? [];

describe("blankNamedNumbers", () => {
  it("blanks one-on-ones in every spelling", () => {
    for (const s of ["Ran weekly 1:1s", "Ran 1-on-1s with the team", "Held one-on-one coaching", "Ran 1 on 1 sessions", "Ran 1:1’s"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("keeps a ratio or a time that only looks like 1:1", () => {
    expect(digits("Grew the ratio to 1:10")).toEqual(["1", "10"]);
    expect(digits("Met at 11:15")).toEqual(["11", "15"]);
  });

  it("blanks versions of standards, languages and frameworks", () => {
    for (const s of ["Met WCAG 2.1 AA", "Built in React 19", "Section 508 audits", "Shipped during COVID-19", "Moved to Python 3.12", "Upgraded to iOS 17", "Used Material Design 3", "Ran the v2 API", "Moved to Tailwind CSS 4", "Built in Unreal Engine 5", "Set up Google Analytics 4"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("keeps a figure that follows a version name", () => {
    expect(digits("React 40% faster")).toEqual(["40"]);
    expect(digits("Grew web 3x")).toEqual(["3"]);
    expect(digits("Android 2M installs")).toEqual(["2"]);
  });

  it("blanks tools and standards named with a number", () => {
    for (const s of ["Rolled out Microsoft 365", "Migrated Office 365", "Ran Dynamics 365", "Ported to .NET 8", "Wrote C# 12", "Led the SOC 2 audit", "Got ISO 27001", "Certified to ISO/IEC 27001:2022", "Passed ISO 9001-2"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("keeps scale written right after a tool name", () => {
    expect(digits("Office 365 seats up 30%")).toEqual(["30"]);
    expect(digits("SOC 2 in 3 months")).toEqual(["3"]);
  });

  it("blanks 2FA, 1Password, 401(k), S/4HANA, PCI DSS, GPT, H.264 and iPhone names (#3001)", () => {
    for (const s of ["Rolled out 2FA for all staff", "Moved secrets to 1Password", "Ran the 401(k) enrollment flow", "Built the 403(b) plan page", "Managed the SAP S/4HANA rollout", "Implemented PCI DSS 4.0", "Got PCI-DSS v3.2.1 sign-off", "Moved to GPT-4 and GPT-4o", "Tested GPT-3.5", "Built H.264 encoders", "Added H.265 playback", "Built the iPhone 15 launch page", "Shipped the iPhone 14 Pro Max page"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("keeps scale after those names (#3001)", () => {
    expect(digits("2FA adoption up 40%")).toEqual(["40"]);
    expect(digits("401(k) sign-ups grew 3x")).toEqual(["3"]);
    expect(digits("Sold 2 iPhone cases")).toEqual(["2"]);
  });

  it("does not blank a SOC number outside 1 to 3", () => {
    expect(digits("Ran SOC 4 shifts")).toEqual(["4"]);
  });

  it("blanks stock phrases", () => {
    for (const s of ["Took it 0-to-1", "Built the product 0→1", "Zero to one launch", "Ran 24/7 support", "Kept it up 24x7", "On call 24/7/365", "Ran 360-degree reviews", "Ran 360 feedback", "A 360° view of the customer"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("blanks 1st-party, 3rd-party, Fortune 500, 9-to-5 and Title 1 (#3002)", () => {
    for (const s of ["Built 3rd-party integrations", "Owned 1st-party data pipelines", "Ran 3rd party audits", "Handled Fortune 500 clients", "Sold to the Fortune 100", "Left a 9-to-5 job", "Supported Title 1 schools"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("keeps a rank, a count and scale near those phrases (#3002)", () => {
    expect(digits("Ranked 1st of 40")).toEqual(["1", "40"]);
    expect(digits("Signed 500 clients")).toEqual(["500"]);
    expect(digits("Fortune 500 revenue up 20%")).toEqual(["20"]);
  });

  it("keeps a real figure written like a stock phrase", () => {
    expect(digits("Grew from 0 to 1M users")).toEqual(["0", "1"]);
    expect(digits("Managed 360 accounts")).toEqual(["360"]);
  });

  it("blanks capitalized 3D and 5G but keeps a day count", () => {
    expect(digits("Led 3D and 5G work")).toEqual([]);
    expect(digits("Cut lead time to 2d")).toEqual(["2"]);
  });

  it("blanks named levels and stages", () => {
    for (const s of ["Sold into K-12", "Owned Tier 1 support", "Ran Phase 2", "Promoted to Level 5", "Raised a Series round 2", "Led the 2.0 relaunch", "Shipped Gen 3", "Planned Sprint #4"]) {
      expect(digits(s), s).toEqual([]);
    }
  });

  it("keeps the other figures in a line with a name", () => {
    expect(digits("Cut Tier 1 tickets by 30%")).toEqual(["30"]);
    expect(digits("Phase 2 saved $4M")).toEqual(["4"]);
  });

  it("keeps a named level followed by scale", () => {
    expect(digits("Tier 1 up 20%")).toEqual(["20"]);
    expect(digits("Stage 3x faster")).toEqual(["3"]);
  });

  it("leaves a line with no names as it was", () => {
    const s = "Grew revenue 40% to $12M in 2 years";
    expect(blankNamedNumbers(s)).toBe(s);
  });
});
