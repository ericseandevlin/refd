import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checksBox, cityOption, CONFIRMATION, consentSaid, degreeOf, degreeOption, inRange, isPlaceholder, listedIn, negationOption, partOption, pickChecks, pickOne, pickOptions, pickRadio, placeName, placeOf, planFill, sameMeaning, scaleOption, sameOption, uploadLabels } from "./fillPlan";

const item = (o: Partial<Parameters<typeof planFill>[0][number]>) => ({ id: "i", kind: "answer" as const, prompt: "Q", required: true, fieldType: "text", options: null, approvedVersionId: null, ...o });

describe("planFill", () => {
  it("numbers a repeated follow-up so it fills its own box, counting unapproved copies too (#2084)", () => {
    const steps = planFill(
      [
        item({ id: "1", prompt: "Felony?", options: ["Yes", "No"], approvedVersionId: "v1" }),
        item({ id: "2", prompt: "If yes, please explain", required: false, approvedVersionId: null }),
        item({ id: "3", prompt: "Non-compete?", options: ["Yes", "No"], approvedVersionId: "v3" }),
        item({ id: "4", prompt: "If yes, please explain", required: false, approvedVersionId: "v4" }),
      ],
      [
        { id: "v1", content: "No" },
        { id: "v3", content: "Yes" },
        { id: "v4", content: "A 6-month non-compete." },
      ],
    );
    expect(steps.map((s) => [s.prompt, s.nth])).toEqual([
      ["Felony?", undefined],
      ["Non-compete?", undefined],
      ["If yes, please explain", 1],
    ]);
  });

  it("uploads resume and cover letter, picks choices, types the rest, skips unapproved and outreach", () => {
    const steps = planFill(
      [
        item({ id: "1", kind: "resume", prompt: "Resume/CV", approvedVersionId: "v1" }),
        item({ id: "2", kind: "cover_letter", prompt: "Cover Letter", required: false, approvedVersionId: null }),
        item({ id: "3", prompt: "Sponsorship?", options: ["Yes", "No"], approvedVersionId: "v3" }),
        item({ id: "4", kind: "field", prompt: "Email", approvedVersionId: "v4" }),
        item({ id: "5", kind: "outreach", prompt: "Maya Ortiz · Recruiter", required: false, approvedVersionId: "v5" }),
      ],
      [
        { id: "v1", content: "# Maya" },
        { id: "v3", content: "No" },
        { id: "v4", content: "maya@example.com" },
        { id: "v5", content: "Hi Maya, I'm applying…" },
      ],
    );
    expect(steps.map((s) => [s.prompt, s.kind, s.content])).toEqual([
      ["Resume/CV", "file", "# Maya"],
      ["Sponsorship?", "choice", "No"],
      ["Email", "text", "maya@example.com"],
    ]);
  });

  it("skips a cover letter the published form never listed, keeping the resume and other uploads (#1210)", () => {
    const items = [
      item({ id: "1", kind: "resume", prompt: "Resume/CV", approvedVersionId: "v1" }),
      item({ id: "2", kind: "cover_letter", prompt: "Cover letter", required: false, approvedVersionId: "v2" }),
      item({ id: "3", kind: "portfolio", prompt: "Transcript", required: false, fieldType: "file", approvedVersionId: "v3" }),
    ];
    const versions = [
      { id: "v1", content: "# Maya" },
      { id: "v2", content: "Dear team" },
      { id: "v3", content: "A+" },
    ];
    expect(planFill(items, versions, { skipLetter: true }).map((s) => s.itemKind)).toEqual(["resume", "portfolio"]);
    expect(planFill(items, versions).map((s) => s.itemKind)).toEqual(["resume", "cover_letter", "portfolio"]);
  });
});

describe("pickOptions (#165)", () => {
  it("takes other spacing plus a bracket note when one option alone says it (#2660)", () => {
    expect(pickOne("Full-time", ["Full Time (40 hrs)", "Part Time"])).toBe(0);
    expect(pickOne("Onsite", ["Remote", "On-site (Boston)", "Hybrid"])).toBe(1);
    expect(pickOptions("Full-time\nOnsite", ["Full Time (40 hrs)", "Part Time", "On-site (Boston)"])).toEqual(["Full Time (40 hrs)", "On-site (Boston)"]);
    // Two options that both say it pick nothing, and a word inside a longer option never counts.
    expect(pickOne("Full-time", ["Full Time (40 hrs)", "Full Time (32 hrs)"])).toBe(-1);
    expect(pickOne("Full-time", ["Full Time Contract (6 months)", "Part Time"])).toBe(-1);
  });
  it("keeps C, C# and C++ apart (#1939)", () => {
    expect(pickOptions("C", ["C++", "Java", "Python"])).toEqual([]);
    expect(pickOptions("C#", ["C", "Java"])).toEqual([]);
    expect(pickOptions("C++\nPython", ["C", "Java", "Python"])).toEqual(["Python"]);
    expect(pickOptions("C++", ["C", "C++", "C#"])).toEqual(["C++"]);
    expect(pickOne("C#", ["C", "Go"])).toBe(-1);
    expect(pickOne("C", ["C++", "C#"])).toBe(-1);
    // Still a word break: "No" starts "No, thanks" and "Yes - I am".
    expect(pickOne("No", ["Yes, I am", "No, thanks"])).toBe(1);
  });

  const work = [
    "Yes, and I will not require employer support for employment visa status now or in the future for continued employment.",
    "Yes, but I will require employer support for employment visa status in the future for continued employment (if you are currently on H-1B, TN, E-3, or O-1 you will select this answer.)",
    "No, and I will require employer support for employment visa status in the future for continued employment.",
  ];
  it("matches the exact option text", () => {
    expect(pickOptions(work[0], work)).toEqual([work[0]]);
  });
  it("ticks several options, one per line, ignoring case and extra spaces", () => {
    expect(pickOptions(`${work[0].toUpperCase()}\n\n  ${work[2]}  `, work)).toEqual([work[0], work[2]]);
  });
  it("accepts an answer cut short, and drops lines that match nothing", () => {
    expect(pickOptions("Yes, but I will require employer support\nMaybe", work)).toEqual([work[1]]);
  });
  it("picks the closest option, not the first that shares a prefix (#632)", () => {
    expect(pickOptions("None", ["No", "None of the above"])).toEqual(["None of the above"]);
    expect(pickOptions("JavaScript (ES6)", ["Java", "JavaScript"])).toEqual(["JavaScript"]);
    expect(pickOptions("Yes, I am authorized", ["Yes", "No"])).toEqual(["Yes"]);
  });
  it("picks none of two or more options the answer only starts (#2602)", () => {
    const cities = ["London, England, United Kingdom", "London, Ontario, Canada", "London, Kentucky, United States"];
    expect(pickOptions("London", cities)).toEqual([]);
    expect(pickOne("London", cities)).toBe(-1);
    expect(pickOne("London, Ontario", cities)).toBe(1);
    expect(pickOne("London", ["London, England, United Kingdom", "Paris, France"])).toBe(0);
    const sponsor = ["No, I will not require sponsorship", "No, but I will in the future", "Yes"];
    expect(pickOne("No", sponsor)).toBe(-1);
    expect(pickOne("No, I will not", sponsor)).toBe(0);
    // An option the answer goes on past still counts when the answer starts several others.
    expect(pickOptions("Yes, I am authorized", ["Yes", "Yes, I am authorized to work in the US", "Yes, I am authorized with a visa"])).toEqual(["Yes"]);
  });
  it("picks the one option that ends the name where the answer ends (#2639)", () => {
    expect(pickOne("New York", ["New York, NY", "New York Mills, MN"])).toBe(0);
    expect(pickOne("Paris", ["Paris Hilton Hotels", "Paris, France"])).toBe(1);
    expect(pickOne("Austin", ["Austin Peay", "Austin (TX)"])).toBe(1);
    expect(pickOne("Austin", ["Austin Peay", "Austin - Texas"])).toBe(1);
    expect(pickOptions("New York", ["New York, NY", "New York Mills, MN"])).toEqual(["New York, NY"]);
    // Two that end there are still neither.
    expect(pickOne("Portland", ["Portland, OR", "Portland, ME", "Portland Heights"])).toBe(-1);
  });
  it("matches a prefix only at a word boundary (#632)", () => {
    expect(pickOptions("Nonprofit", ["No", "Yes"])).toEqual([]);
  });
  it("uses the answer as-is when the question listed no options", () => {
    expect(pickOptions("Remote", [])).toEqual(["Remote"]);
  });
});

describe("planFill options", () => {
  it("carries a choice item's options to the browser step", () => {
    const [s] = planFill([item({ id: "1", prompt: "Work authorization", options: ["Yes", "No"], approvedVersionId: "v1" })], [{ id: "v1", content: "Yes" }]);
    expect(s.options).toEqual(["Yes", "No"]);
  });
});

describe("checksBox (#669)", () => {
  it("ticks on yes, true and the consent verbs, alone or leading the answer", () => {
    for (const a of ["yes", "Yes", "TRUE", "agree", "I agree", "I acknowledge", "I confirm", "I consent", "I certify the above is true", "Accept", "Yes, I agree", "yes - happy to", "  yes  "]) expect(checksBox(a), a).toBe(true);
  });
  it("ticks on past tense and read-and-agree answers (#681)", () => {
    for (const a of ["Agreed", "Acknowledged.", "Confirmed", "Accepted", "Consented", "Certified", "I have read and agree", "I've read and acknowledge", "I’ve read and acknowledge", "I read and agree", "I understand and agree", "I understand", "I agreed to the terms"]) expect(checksBox(a), a).toBe(true);
  });
  it("ticks on read-and-understand answers (#796)", () => {
    for (const a of ["I have read and understand the privacy policy", "I've read and understood", "I’ve read and understood the terms", "I read and understand", "I understood"]) expect(checksBox(a), a).toBe(true);
    for (const a of ["I have read and do not understand", "I have read and do not agree"]) expect(checksBox(a), a).toBe(false);
  });
  it("ticks on hereby, a bare understood and read-and-agreed (#899)", () => {
    for (const a of ["I hereby agree", "I hereby certify that the information above is true", "I hereby acknowledge", "Understood", "Understood.", "Read and agreed", "Read and understood"]) expect(checksBox(a), a).toBe(true);
    for (const a of ["I hereby decline", "Understanding pending", "Read and declined", "I hereby do not agree"]) expect(checksBox(a), a).toBe(false);
  });
  it("ticks on authorize, attest and affirm (#911)", () => {
    for (const a of ["I authorize", "I authorise", "I attest", "I affirm", "Authorized", "I authorize Acme to conduct a background check", "I hereby attest that the above is true", "I affirm the information is accurate"]) expect(checksBox(a), a).toBe(true);
    for (const a of ["I do not authorize", "Authorization pending", "Affirmative action statement"]) expect(checksBox(a), a).toBe(false);
  });

  it("ticks for a read-and-understood list, a review, a declaration and a given consent (#1824)", () => {
    for (const a of ["I have read, understood and agree", "I have read, understood, and agree to the terms", "I've read, understood and accept", "Read, understood and agreed", "I have reviewed and agree", "Reviewed and understood", "I declare", "I hereby declare that the above is true", "Declared", "I give my consent", "I give consent", "I hereby give my consent"]) expect(checksBox(a), a).toBe(true);
    for (const a of ["I have read the privacy notice", "I have read, understood and do not agree", "I have reviewed the terms", "I give up", "Declaration pending"]) expect(checksBox(a), a).toBe(false);
  });
  it("ticks for the present tense of the read-and-understand list (#2426)", () => {
    for (const a of ["I have read, understand and agree", "I have read, understand, and agree to the Privacy Policy", "I've read, understand and accept", "Read, understand and agree"]) expect(checksBox(a), a).toBe(true);
    for (const a of ["I have read, understand and do not agree", "I have read, understand the terms"]) expect(checksBox(a), a).toBe(false);
  });
  it("leaves the box on no, empty or anything else", () => {
    for (const a of ["", "No", "false", "No, I do not agree", "I do not agree", "I don't consent", "Yesterday", "Agreement pending", "N/A", "Maybe", "I have read the terms", "I do not understand", "Disagreed", "Acceptance pending"]) expect(checksBox(a), a).toBe(false);
  });
});

describe("blank options (#722)", () => {
  it("never prefix-match an answer that starts with a symbol", () => {
    expect(pickOne("$95,000", ["  ", "$100,000 - $150,000", "$150,000+"])).toBe(-1);
    // The band that holds it is still picked, by range, never by prefix (#2322).
    expect(pickOne("$185,000", ["  ", "$100,000 - $150,000", "$150,000+"])).toBe(2);
    expect(pickOptions("(none)", [" ", "Figma"])).toEqual([]);
    expect(pickOne("$150,000+", ["", "$150,000+"])).toBe(1);
    // #1255
    expect(pickOne("I don't wish to answer", ["Yes", "No", "I don’t wish to answer"])).toBe(2);
    expect(pickOne("I don’t know", ["Yes", "No", "I don't know"])).toBe(2);
    expect(pickOptions("Women’s network\n“Other”", ["Women's network", "\"Other\"", "None"])).toEqual(["Women's network", "\"Other\""]);
  });
});

describe("dashes (#1277)", () => {
  it("an en or em dash in an option matches a hyphen in the answer, and the reverse", () => {
    const race = ["White – A person having origins in any of the original peoples of Europe", "Hispanic or Latino – A person of Cuban, Mexican or other Spanish culture"];
    expect(pickOne("Hispanic or Latino - A person of Cuban, Mexican or other Spanish culture", race)).toBe(1);
    expect(pickOne("Yes - I am authorized to work in the US", ["Yes—I am authorized to work in the US", "No—I am not authorized"])).toBe(0);
    expect(pickOptions("Full-time – onsite", ["Full-time - onsite", "Part-time - remote"])).toEqual(["Full-time - onsite"]);
  });
});

describe("pickOne: Yes and No on Y/N and True/False options (#2589)", () => {
  it("picks the one-letter or true/false option", () => {
    expect(pickOne("Yes", ["Select", "Y", "N"])).toBe(1);
    expect(pickOne("No", ["Select", "Y", "N"])).toBe(2);
    expect(pickOne("yes", ["True", "False"])).toBe(0);
    expect(pickOne("No", ["True", "False"])).toBe(1);
  });
  it("still takes an exact option first and never a word that starts with Y or N", () => {
    expect(pickOne("No", ["Y", "N", "No"])).toBe(2);
    expect(pickOne("Yes", ["Yearly", "Monthly"])).toBe(-1);
    expect(pickOne("No", ["Never", "N/A"])).toBe(-1);
  });
});

describe("pickOne: Yes and No in the form's own language (#2627)", () => {
  it("picks oui/non, ja/nein, sí/no, sim/não, ja/nee and tak/nie", () => {
    expect(pickOne("Yes", ["Oui", "Non"])).toBe(0);
    expect(pickOne("No", ["Oui", "Non"])).toBe(1);
    expect(pickOne("Yes", ["Ja", "Nein"])).toBe(0);
    expect(pickOne("No", ["Ja", "Nein"])).toBe(1);
    expect(pickOne("Yes", ["Sí", "No"])).toBe(0);
    expect(pickOne("Yes", ["Si", "No"])).toBe(0);
    expect(pickOne("Yes", ["Sì", "No"])).toBe(0);
    expect(pickOne("No", ["Sim", "Não"])).toBe(1);
    expect(pickOne("No", ["Ja", "Nee"])).toBe(1);
    expect(pickOne("No", ["Ja", "Nej"])).toBe(1);
    expect(pickOne("Yes", ["Nie", "Tak"])).toBe(1);
  });
  it("takes whole options only", () => {
    expect(pickOne("Yes", ["Jahr", "Monat"])).toBe(-1);
    expect(pickOne("No", ["None", "Nicht zutreffend"])).toBe(-1);
  });
});

describe("pickOne (#695)", () => {
  const long = "I acknowledge that I have read and understood the privacy notice for job applicants in the United States";
  it("takes exact text, then a word-boundary prefix either way, then a long label by its first 80 characters", () => {
    expect(pickOne("Yes", ["Select", "Yes", "No"])).toBe(1);
    expect(pickOne("yes ", ["Select", "Yes", "No"])).toBe(1);
    expect(pickOne("Yes, I am authorized to work in the US", ["Select", "Yes", "No"])).toBe(1);
    expect(pickOne("No", ["Select", "None of the above", "No, I do not have a disability"])).toBe(2);
    expect(pickOne("None", ["No", "None of the above"])).toBe(1);
    expect(pickOne(`${long}.`, ["Select", `${long} (2026 edition)`])).toBe(1);
  });
  it("matches the same text written with or without hyphens, spaces or an apostrophe (#1518)", () => {
    expect(pickOne("Full time", ["Select", "Full-time", "Part-time"])).toBe(1);
    expect(pickOne("Onsite", ["Remote", "Hybrid", "On-site"])).toBe(2);
    expect(pickOne("Bachelors", ["Associate's", "Bachelor's", "Master's"])).toBe(1);
    // A last word "degree" on either side doesn't count (#2522).
    expect(pickOne("Bachelors", ["Associate's Degree", "Bachelor's Degree", "Master's Degree"])).toBe(1);
    expect(pickOne("Masters", ["Bachelor's Degree", "Master's Degree"])).toBe(1);
    expect(pickOne("Bachelor's degree", ["High school", "Bachelors", "Masters"])).toBe(1);
    expect(sameOption("Master's degree", ["Bachelors", "Masters"])).toBe("Masters");
    expect(pickOptions("Bachelors\nMasters", ["Bachelor's Degree", "Master's Degree", "Doctorate"])).toEqual(["Bachelor's Degree", "Master's Degree"]);
    // "Degree" alone stays an option of its own.
    expect(pickOne("Degree", ["No degree", "Degree"])).toBe(1);
    expect(pickOne("Nonbinary", ["Man", "Woman", "Non-binary"])).toBe(2);
    expect(pickOne("Part time ✱", ["Full-time", "Part-time"])).toBe(1);
    expect(pickOptions("Full time\nContract", ["Full-time", "Part-time", "Contract"])).toEqual(["Full-time", "Contract"]);
    // Whole text only: "No" is still not "None".
    expect(pickOne("No", ["None", "Yes"])).toBe(-1);
  });
  it("never joins two numbers into one: '12' is not the '1-2' range (#1549)", () => {
    // Never "1-2 years"; "10+ years" holds it (#2282).
    expect(pickOne("12 years", ["Less than 1 year", "1-2 years", "3-5 years", "6-10 years", "10+ years"])).toBe(4);
    expect(sameOption("12", ["0-1", "1-2", "3-5", "6-10", "10+"])).toBe("10+");
    expect(sameOption("12 weeks", ["Immediately", "1-2 weeks", "1 month"])).toBeUndefined();
    expect(sameOption("15", ["1.5", "2"])).toBeUndefined();
    expect(pickOptions("15 years", ["1-5 years", "6-10 years", "11-15 years", "15+ years"])).not.toContain("1-5 years");
    // A range still lands on itself however it's spaced.
    expect(pickOne("1 - 2 years", ["Less than 1 year", "1-2 years", "3-5 years"])).toBe(1);
    expect(pickOne("3–5 years", ["1-2 years", "3-5 years"])).toBe(1);
  });
  it("is -1 when no option fits", () => {
    expect(pickOne("They/them", ["She/her", "He/him"])).toBe(-1);
    expect(pickOne("Maybe", ["Yes", "No"])).toBe(-1);
    expect(pickOne("Yes", [])).toBe(-1);
  });
});

describe("pickRadio (#2727)", () => {
  it("picks a radio in other words, as a dropdown does", () => {
    expect(pickRadio("ASAP", ["Available immediately", "In 2 weeks"])).toEqual(["Available immediately"]);
    expect(pickRadio("Immediately", ["Available immediately", "In 2 weeks"])).toEqual(["Available immediately"]);
    expect(pickRadio("Remote", ["Fully remote", "Hybrid", "In office"])).toEqual(["Fully remote"]);
    expect(pickRadio("On-site", ["Fully remote", "Hybrid", "In office"])).toEqual(["In office"]);
    expect(pickRadio("ET", ["Eastern Time", "Pacific Time"])).toEqual(["Eastern Time"]);
    expect(pickRadio("Prefer not to say", ["Yes", "No", "I don't wish to answer"])).toEqual(["I don't wish to answer"]);
    expect(pickRadio("Referral", ["Employee referral", "Careers page", "Other"])).toEqual(["Employee referral"]);
    expect(pickRadio("Company website", ["Employee referral", "Careers page", "Other"])).toEqual(["Careers page"]);
    expect(pickRadio("US citizen", ["U.S. Citizen", "Green card holder"])).toEqual(["U.S. Citizen"]);
    expect(pickRadio("Not applicable", ["Yes", "No", "N/A"])).toEqual(["N/A"]);
    expect(pickRadio("Freelance", ["Full-time", "Contractor / Freelance"])).toEqual(["Contractor / Freelance"]);
  });

  it("takes the first line that lands, one pick only", () => {
    expect(pickRadio("Nothing here\nNo\nYes", ["Yes", "No"])).toEqual(["No"]);
    expect(pickRadio("No", ["No", "None of the above"])).toEqual(["No"]);
    expect(pickRadio("Something else", ["Yes", "No"])).toEqual([]);
    expect(pickRadio("Free text\nSecond", [])).toEqual(["Free text"]);
    expect(pickRadio("", ["Yes"])).toEqual([]);
  });
});

describe("pickChecks (#2772)", () => {
  it("ticks boxes in other words, as a dropdown picks", () => {
    expect(pickChecks("United States\nUnited Kingdom", ["USA", "Canada", "UK"])).toEqual(["USA", "UK"]);
    expect(pickChecks("United Arab Emirates", ["UAE", "Qatar"])).toEqual(["UAE"]);
    expect(pickChecks("LinkedIn\nGoogle", ["Job board (LinkedIn, Indeed, etc.)", "Search engine (Google, Bing)", "Referral"])).toEqual([
      "Job board (LinkedIn, Indeed, etc.)",
      "Search engine (Google, Bing)",
    ]);
    expect(pickChecks("Remote\nOn-site", ["Fully remote", "Hybrid", "In office"])).toEqual(["Fully remote", "In office"]);
    expect(pickChecks("PhD", ["Bachelor's", "Master's", "Doctorate (PhD)"])).toEqual(["Doctorate (PhD)"]);
  });

  it("keeps what pickOptions already ticked", () => {
    const options = ["Figma", "Sketch", "Adobe Creative Suite", "None of the above"];
    expect(pickChecks("Figma\nAdobe", options)).toEqual(["Figma", "Adobe Creative Suite"]);
    expect(pickChecks("None", options)).toEqual(["None of the above"]);
    expect(pickChecks("Figma\nfigma", options)).toEqual(["Figma"]);
    expect(pickChecks("Nothing here", options)).toEqual([]);
    expect(pickChecks("Free text\nSecond", [])).toEqual(["Free text", "Second"]);
  });

  it("ticks each box once when two lines mean it", () => {
    expect(pickChecks("USA\nUnited States", ["USA", "Canada"])).toEqual(["USA"]);
  });
});

describe("CONFIRMATION (#692, #748, #762)", () => {
  it("reads the usual thank-you pages as sent", () => {
    for (const t of [
      "Thank you for applying!",
      "Thanks for applying to Acme",
      "Thanks for your application. We'll be in touch.",
      "Thank you for submitting your application",
      "Application submitted!",
      "Your application has been received",
      "Your application was successfully submitted.",
      "Application sent",
      "We have successfully received your application",
      "We’ve received your application",
      "You have successfully applied for this position",
      // #748
      "Thanks for your interest! We received your application.",
      "Thank you for your submission",
      "Thanks, we got your application!",
      // #762
      "Your submission has been received",
      "We have received your submission.",
      "Your application for Senior Product Designer has been received",
      "Your application for the role was successfully submitted",
      "Your candidacy has been submitted",
      // innerText can run inline text together.
      "Submit applicationThank you for applying",
      // #844: a later sentence still counts.
      "Once you applied, we said we'd write. Your application has been received.",
      "Thank you! Your application has been submitted.",
      // #886: a negation earlier in the line doesn't hide a real confirmation.
      "Don't close this page yet. You have successfully applied.",
      "Not what you expected? You have successfully submitted your application.",
      // #1154
      "Your application to Acme has been submitted.",
      "Your application with Acme has been received!",
      // #1452: Workday-style thank-you pages.
      "You have submitted your application",
      "You've submitted your application for Senior Designer.",
      "You’ve submitted your application.",
      // #1621
      "Success! Your application is complete.",
      "Application complete",
      "Your application is complete. We'll be in touch.",
      "Thank you! Your application has been completed.",
      // #1647
      "Submission complete",
      "Your submission is complete.",
      "Your submission has been completed.",
      "Your application has been successfully completed.",
      "Applied successfully!",
      // #1728
      "You have successfully completed the application",
      "You've successfully completed your application.",
      "Your application is in!",
      "Your application is in.",
      "Thank-you for applying",
      "Thankyou for applying",
      "Thanks! Your resume has been submitted.",
      "Your CV was submitted",
      // #1802: a "could not" elsewhere on the page, or in an earlier sentence, does not undo the confirmation
      "We could not be happier to hear from you. Your application has been received.",
      "Thank you, your application has been received. If we cannot verify your details, we will email you.",
      // #1777
      "Success! You've applied.",
      "You have applied to Acme.",
      "You’ve applied for Product Designer!",
      "You have now applied",
      // #1858
      "Thanks, Jane! Your application is on its way.",
      "Your application is now on its way to the hiring team.",
      "Application completed successfully",
      "Your application was completed successfully.",
      "Applied!",
      "Product Designer\nApplied!\nWe will be in touch.",
      // #1875
      "Thank you so much for applying!",
      "Thank you very much for your application.",
      "Thank you so very much for applying to Acme.",
      "Thanks again for applying to Acme.",
      "Thanks so much for your submission",
      // #1886
      "Your application is submitted",
      "Thanks! Your application is now submitted.",
      "Your application is received.",
      "Your submission is received",
      "Your application is successfully submitted.",
      // #2250: still sent
      "Your application has been submitted. Make sure to check your email.",
      "Thanks! Your application to Acme was received.",
      // #1992
      "Your application to Acme is complete.",
      "Thanks! Your application for Product Designer has been completed.",
      "Your application with Acme was completed successfully.",
      "Done! You applied to Acme.",
      "You applied for Product Designer",
      "Thanks, Jane.\nYou applied to Acme!",
      // #2360
      "Your application has successfully been submitted.",
      "Your application has now been received.",
      "Your application for Sr. Software Engineer has been submitted.",
      "Your application to Acme, Inc. was received.",
      "Your application for Node.js Developer has successfully been submitted.",
      "Your application for Jr. Designer is complete.",
    ])
      expect(CONFIRMATION.test(t), t).toBe(true);
  });
  it("does not read a form page as sent", () => {
    for (const t of [
      "Thank you for your interest in joining our team. Please complete the form below.",
      "Thank you",
      "Submit application",
      "Apply for this job",
      "Before your application is submitted, review your answers.",
      "Application questions",
      "Once we receive your application, we will review it.",
      // #762
      "Your application for this role will be reviewed once it is submitted.",
      "Before your submission is sent, check your answers.",
      // #844
      "Once your application has been received, we will review it.",
      "After you have successfully submitted your application, you will get an email.",
      "When your application has been submitted, a recruiter will reach out.",
      "If your application was received, you will get an email within a day.",
      "Upon successfully submitting, you'll see a summary.",
      "We will contact you after your application has been received.",
      // #886: a failed submit says it didn't go through.
      "Your application was not successfully submitted. Please correct the errors below.",
      "Your application could not be successfully submitted.",
      "Your application couldn't be successfully submitted.",
      "You have not successfully applied yet.",
      "You have never successfully applied for this role.",
      "Your application has not been successfully submitted.",
      // #1115: "unsuccessfully" is a failed submit too.
      "Your application was unsuccessfully submitted.",
      "Application unsuccessfully submitted, please try again",
      // #1154
      "Your application has not yet been successfully submitted.",
      "Your application hasn't yet been successfully submitted.",
      "No application has been submitted yet.",
      "Once your application to Acme has been received, we will review it.",
      // #2360: a dot inside the title still keeps these out.
      "Once your application for Sr. Designer has been received, we will review it.",
      "Make sure your application to Acme, Inc. has been submitted.",
      "Visit acme.com. Your application for this role was not received.",
      // #1452
      "Once you have submitted your application, we will email you.",
      "Have you submitted your application yet?",
      "You have not submitted your application.",
      // #1621
      "Once your application is complete, click Submit.",
      "Your application is incomplete.",
      "Make sure your application is complete before you submit.",
      "Please check that your application is complete.",
      "Application complete: 80%",
      "Your application is not complete.",
      // #1647
      "Your submission is not complete.",
      "Please complete your submission.",
      "Make sure your submission is complete.",
      "Submission complete: 2 of 5 steps",
      "You have not applied successfully.",
      // #1728
      "Make sure your application is in by Friday.",
      "Make sure your application is in.",
      "Your application is in progress.",
      "Once you have successfully completed the application, we will review it.",
      "Have you successfully completed your application?",
      "You have not successfully completed the application.",
      "Your resume was received",
      "Resume uploaded",
      "Your resume has not been submitted",
      // #1777
      "Have you applied to Acme before?",
      "You have applied to this job before.",
      "You've already applied for this role previously.",
      "If you have applied, check your email.",
      "Once you have applied, we will email you.",
      "You have not applied yet.",
      // #1802
      "We could not confirm your application has been received.",
      "We couldn't verify that your application was submitted. Please try again.",
      "We were unable to confirm that your application was received",
      "The site failed to confirm your submission was received.",
      "We can't tell if your application was sent.",
      // #1858
      "Your application has been submitted unsuccessfully.",
      "Application was sent unsuccessfully",
      "Applied! 3 days ago",
      "Jobs you applied! to",
      "Is your application on its way? Check your email.",
      // #1875
      "Thank you so much for your interest. Please complete the form below.",
      "Thanks again for considering Acme.",
      "Once you apply, thank you so much for applying will show here.",
      // #1886
      "Your application is not submitted.",
      "Your application is not yet submitted.",
      "Once your application is submitted, we will review it.",
      "Until your application is submitted, you can edit it.",
      "Make sure your application is submitted by Friday.",
      "Please check that your application is received.",
      "Your application is submitted only after the last step.",
      // #2250
      "Please make sure your application has been submitted before closing this window.",
      "Check that your application was received.",
      "Verify your application has been submitted.",
      "Ensure that your application has been received.",
      "To confirm your application was submitted, check your email.",
      "Make sure your application to Acme has been submitted.",
      // #1992
      "Make sure your application to Acme is complete.",
      "Please check that your application for this role is complete.",
      "Your application to Acme is incomplete.",
      "Your application to Acme is not complete.",
      "Once your application to Acme is complete, click Submit.",
      "Your application to Acme is complete only after the last step.",
      "Have you applied to Acme before?",
      "When you applied to Acme, did you use a referral?",
      "You applied to this job before.",
      "You applied for this role previously.",
      "Jobs you applied to",
      "If you applied for this role, check your email.",
      // #2871: small print about other applications, not this one.
      "Any application submitted without a cover letter will not be considered.",
      "Each application received is reviewed by a person.",
      "Every application submitted through an agency will be declined.",
      "An application sent via email must include a portfolio.",
    ])
      expect(CONFIRMATION.test(t), t).toBe(false);
  });
  it("is the same pattern the extension scripts use", () => {
    for (const f of ["fill.js", "background.js"]) {
      const src = readFileSync(path.resolve(__dirname, "../../../extension/firefox", f), "utf8");
      expect(src, f).toContain(`const THANKS = /${CONFIRMATION.source}/i;`);
    }
  });
});

describe("uploadLabels (#918)", () => {
  const f = (itemKind: string, prompt: string, kind = "file") => ({ itemKind, prompt, kind }) as Parameters<typeof uploadLabels>[0][number];
  it("gives a portfolio upload its own name so it can't overwrite the resume", () => {
    expect(uploadLabels([f("resume", "Resume/CV"), f("answer", "Portfolio"), f("field", "Phone", "text"), f("answer", "Writing sample")])).toEqual(["Resume", "Portfolio", null, "Writing sample"]);
  });
  it("numbers a repeat, like two cover letter items", () => {
    expect(uploadLabels([f("resume", "Resume"), f("cover_letter", "Cover letter"), f("cover_letter", "Additional letter"), f("answer", "Cover Letter")])).toEqual(["Resume", "Cover Letter", "Cover Letter 2", "Cover Letter 3"]);
  });
  it("strips characters a file name can't carry and falls back when nothing is left", () => {
    expect(uploadLabels([f("answer", "Portfolio / work samples?"), f("answer", "***")])).toEqual(["Portfolio work samples", "Document"]);
  });
  it("never hands out a label twice, even when a prompt already ends in a number (#1378)", () => {
    expect(uploadLabels([f("answer", "Attachment"), f("answer", "Attachment"), f("answer", "Attachment 2")])).toEqual(["Attachment", "Attachment 2", "Attachment 2 2"]);
    expect(uploadLabels([f("answer", "Attachment 2"), f("answer", "Attachment"), f("answer", "Attachment")])).toEqual(["Attachment 2", "Attachment", "Attachment 3"]);
    expect(uploadLabels([f("answer", "attachment"), f("answer", "Attachment")])).toEqual(["attachment", "Attachment 2"]);
  });
  it("keeps accented letters in a label (#1198)", () => {
    expect(uploadLabels([f("answer", "Carta de presentación"), f("answer", "Échantillon d'écriture")])).toEqual(["Carta de presentación", "Échantillon d écriture"]);
  });
});

describe("options with a required mark (#1061)", () => {
  it("matches \"Yes*\" the way the extension does", () => {
    expect(pickOne("Yes, I am authorized", ["Yes*", "No*"])).toBe(0);
    expect(pickOptions("Spanish\nFrench", ["English*", "Spanish*", "French*"])).toEqual(["Spanish*", "French*"]);
  });
});

describe("country and state short forms (#2032)", () => {
  it("picks the full name for a short form, and the short form for a full name", () => {
    expect(pickOne("USA", ["Canada", "United States", "United Kingdom"])).toBe(1);
    expect(pickOne("US", ["Canada", "United States of America"])).toBe(1);
    expect(pickOne("U.S.", ["Canada", "United States"])).toBe(1);
    expect(pickOne("United States", ["USA", "Canada", "UK"])).toBe(0);
    expect(pickOne("UK", ["United States", "Ukraine", "United Kingdom"])).toBe(2);
    expect(pickOne("NY", ["New Jersey", "New York", "Nevada"])).toBe(1);
    expect(pickOne("New York", ["NJ", "NY", "CA"])).toBe(1);
    expect(pickOne("Washington, D.C.", ["Washington", "District of Columbia"])).toBe(1);
    expect(pickOne("The Netherlands", ["Germany", "Netherlands"])).toBe(1);
  });

  it("exact text still wins, and a short form only in capitals or with dots", () => {
    expect(pickOne("Washington", ["District of Columbia", "Washington"])).toBe(1);
    expect(pickOne("us", ["United States", "Canada"])).toBe(-1);
    expect(pickOne("in", ["Indiana", "India"])).toBe(-1);
    expect(pickOne("IN", ["India", "Indiana"])).toBe(1);
    expect(pickOne("Me", ["Maine", "Someone else"])).toBe(-1);
  });

  it("a draft or saved answer of 'USA' lands on the form's 'United States'", () => {
    expect(sameOption("USA", ["Canada", "United States"])).toBe("United States");
    expect(sameOption("Paris", ["Canada", "United States"])).toBeUndefined();
  });

  it("types the full name into a list that loads as you type", () => {
    expect(placeName("USA")).toBe("United States");
    expect(placeName("NY")).toBe("New York");
    expect(placeName("DC")).toBe("District of Columbia");
    expect(placeName("Paris")).toBeNull();
    expect(placeOf("ny")).toBeNull();
  });
});

describe("a city with a country written in full (#2761)", () => {
  it("picks the city however the option writes its region", () => {
    expect(pickOne("Toronto, Canada", ["Toronto, ON", "Vancouver, BC"])).toBe(0);
    expect(pickOne("Toronto, Canada", ["Vancouver, British Columbia", "Toronto, Ontario"])).toBe(1);
    expect(pickOne("Berlin, Germany", ["Munich", "Berlin"])).toBe(1);
    expect(pickOne("Sydney, Australia", ["Melbourne, VIC", "Sydney, NSW"])).toBe(1);
    expect(pickOne("Auckland, NZ", ["Auckland", "Wellington"])).toBe(0);
  });
  it("still reads a comma that is not a place as no city", () => {
    expect(cityOption("Toronto, maybe", ["Toronto, ON", "Vancouver, BC"])).toBe(-1);
    expect(placeOf("nz")).toBeNull();
  });
  it("types the country as written", () => {
    expect(placeName("india")).toBe("India");
    expect(placeName("New Zealand")).toBe("New Zealand");
  });
});

describe("a country under its official or older name (#2782)", () => {
  it.each([
    ["Syria", "Syrian Arab Republic"],
    ["Laos", "Lao People's Democratic Republic"],
    ["Lao PDR", "Laos"],
    ["Macedonia", "North Macedonia"],
    ["Swaziland", "Eswatini"],
    ["Burma", "Myanmar"],
    ["Ivory Coast", "Côte d’Ivoire"],
    ["Cote d'Ivoire", "Côte d'Ivoire"],
    ["Cape Verde", "Cabo Verde"],
    ["East Timor", "Timor-Leste"],
    ["Brasil", "Brazil"],
  ])("picks %j for %j, and the reverse", (a, b) => {
    expect(pickOne(a, ["Jordan", b, "Thailand"])).toBe(1);
    expect(pickOne(b, ["Jordan", a, "Thailand"])).toBe(1);
  });
  it("reads them in a city's place too", () => {
    expect(pickOne("Yangon, Burma", ["Yangon", "Mandalay"])).toBe(0);
  });
});

describe("the UK under its ISO name (#2889)", () => {
  const iso = ["United Arab Emirates", "United Kingdom of Great Britain and Northern Ireland", "United States of America", "United States Minor Outlying Islands"];
  it.each(["UK", "U.K.", "GB", "Great Britain", "Britain", "United Kingdom"])("picks it for %j", (a) => {
    expect(pickOne(a, iso)).toBe(1);
  });
  it("picks the short name for the long one", () => {
    expect(pickOne("United Kingdom of Great Britain and Northern Ireland", ["US", "UK", "CA"])).toBe(1);
    expect(pickOne("United Kingdom of Great Britain and Northern Ireland", ["United States", "United Kingdom"])).toBe(1);
  });
  it("types United Kingdom into a list that loads as you type", () => {
    expect(placeName("United Kingdom of Great Britain and Northern Ireland")).toBe("United Kingdom");
    expect(placeName("UK")).toBe("United Kingdom");
  });
  it("still picks the US on the same list", () => {
    expect(pickOne("US", iso)).toBe(2);
  });
});

describe("a Canadian province by its code or full name (#2612)", () => {
  const provinces = ["Alberta", "British Columbia", "Manitoba", "New Brunswick", "Newfoundland and Labrador", "Nova Scotia", "Ontario", "Prince Edward Island", "Quebec", "Saskatchewan"];
  it("picks the province a code names", () => {
    expect(provinces[pickOne("ON", provinces)]).toBe("Ontario");
    expect(provinces[pickOne("BC", provinces)]).toBe("British Columbia");
    expect(provinces[pickOne("QC", provinces)]).toBe("Quebec");
    expect(provinces[pickOne("Québec", provinces)]).toBe("Quebec");
    expect(provinces[pickOne("NL", provinces)]).toBe("Newfoundland and Labrador");
  });
  it("picks the code a full name names", () => {
    expect(pickOne("Ontario", ["AB", "BC", "ON", "QC"])).toBe(2);
  });
  it("leaves lowercase words alone", () => {
    expect(placeOf("on")).toBeNull();
    expect(placeOf("On")).toBeNull();
    expect(pickOne("on", provinces)).toBe(-1);
  });
  it("types the full name into a list that loads as you type", () => {
    expect(placeName("ON")).toBe("Ontario");
    expect(placeName("NL")).toBe("Newfoundland and Labrador");
    expect(placeName("PEI")).toBe("Prince Edward Island");
  });
});

describe("a number answer picks the range that holds it (#2282)", () => {
  const years = ["0-2 years", "3-5 years", "6-9 years", "10+ years"];
  it("picks the one range on a dropdown", () => {
    expect(pickOne("7 years", years)).toBe(2);
    expect(pickOne("7", years)).toBe(2);
    expect(pickOne("12", years)).toBe(3);
    expect(pickOne("12", ["Less than 1 year", "1-2 years", "3-5 years", "6-10 years", "10 or more years"])).toBe(4);
    expect(pickOne("0.5", ["Less than 1 year", "1-2 years", "3-5 years"])).toBe(0);
    expect(pickOne("11", ["1 to 5 years", "6 to 10 years", "More than 10 years"])).toBe(2);
    expect(pickOne("7 years of experience", ["1 to 5 years", "6 to 10 years", "More than 10 years"])).toBe(1);
  });
  it("keeps a saved or drafted number in the form's spelling", () => {
    expect(sameOption("7", ["0-2", "3-5", "6-9", "10+"])).toBe("6-9");
  });
  it("needs the units to agree and only one range to hold it", () => {
    expect(pickOne("2 weeks", ["Immediately", "1-2 weeks", "1 month"])).toBe(1);
    expect(pickOne("2 weeks", ["Immediately", "1-2 months", "3 months"])).toBe(-1);
    expect(inRange("10", ["6-10 years", "10+ years"])).toBe(-1);
    expect(inRange("2.5", years)).toBe(-1);
  });
  it("reads a unit cut short with a dot (#2658)", () => {
    const yrs = ["0-2 yrs.", "3-5 yrs.", "6+ yrs."];
    expect(pickOne("5 years", yrs)).toBe(1);
    expect(pickOne("10 years", yrs)).toBe(2);
    expect(pickOne("1.5 years", yrs)).toBe(0);
    expect(pickOne("3 months", ["Less than 2 mos.", "2-6 mos.", "6+ mos."])).toBe(1);
    expect(pickOne("2 weeks", ["1 wk.", "2 wks.", "3+ wks."])).toBe(1);
  });
  it("reads an option that ends in 'notice' as its length (#2659)", () => {
    const notice = ["Immediately", "1 week notice", "2 weeks notice", "1 month notice"];
    expect(pickOne("Two weeks", notice)).toBe(2);
    expect(pickOne("14 days", notice)).toBe(2);
    expect(pickOne("4 weeks", notice)).toBe(3);
    expect(pickOne("14 days", ["1 week's notice", "2 weeks' notice", "1 month's notice"])).toBe(1);
    expect(pickOne("1 month", ["2 weeks notice period", "1 month notice period"])).toBe(1);
    expect(pickOne("2 weeks", ["Less than 2 weeks notice", "2-4 weeks notice", "More than 4 weeks notice"])).toBe(1);
  });
  it("reads the band in brackets after a level name (#2622)", () => {
    const levels = ["Junior (0-3 years)", "Mid (4-7 years)", "Senior (8+ years)"];
    expect(pickOne("12 years", levels)).toBe(2);
    expect(pickOne("5", levels)).toBe(1);
    expect(pickOne("6 months", ["Entry level (less than a year)", "Associate (1-3 years)"])).toBe(0);
    // Words both sides of the brackets, or no number inside, stay as they were.
    expect(inRange("12", ["Senior (8+) level", "Mid (4-7) level"])).toBe(-1);
    expect(inRange("12", ["Senior (lead)", "Mid (IC)"])).toBe(-1);
  });
  it("reads months or weeks against a band in years when no option holds it in its own unit (#2517)", () => {
    const ys = ["0-1 years", "1-3 years", "3-5 years", "5+ years"];
    expect(pickOne("6 months", ys)).toBe(0);
    expect(pickOne("18 months", ys)).toBe(1);
    expect(pickOne("6 months", ["Less than 1 year", "1-2 years", "3+ years"])).toBe(0);
    expect(pickOne("26 weeks", ["Less than 1 year", "1-2 years", "3+ years"])).toBe(0);
    expect(pickOne("12 months", ["1 year", "2 years", "3 years"])).toBe(0);
    // An option in the answer's own unit still wins.
    expect(pickOne("18 months", ["Less than 6 months", "6-18 months", "2+ years"])).toBe(1);
    // A converted number on two bands' shared end stays blank, as in its own unit.
    expect(inRange("24 months", ["1-2 years", "2+ years"])).toBe(-1);
    // Weeks against months: "2 weeks" is still never "1-2 months".
    expect(pickOne("2 weeks", ["Immediately", "1-2 months", "3 months"])).toBe(-1);
    // Days, hours and percent never convert.
    expect(inRange("180 days", ys)).toBe(-1);
    expect(inRange("50%", ys)).toBe(-1);
  });
  it("reads number words in an option or answer (#2516)", () => {
    const words = ["Less than one year", "One to three years", "Three to five years", "Five or more years"];
    expect(pickOne("7 years", words)).toBe(3);
    expect(pickOne("2", words)).toBe(1);
    expect(pickOne("2 years", words)).toBe(1);
    expect(pickOne("0.5", words)).toBe(0);
    expect(inRange("Two years", ["0-1 years", "2-3 years"])).toBe(1);
    expect(inRange("Twenty-five years", ["Under 20 years", "20 or more years"])).toBe(1);
    expect(inRange("twenty five", ["Under 20 years", "20 or more years"])).toBe(1);
    // Ends shared by two bands still pick nothing, as with digits.
    expect(inRange("3", words)).toBe(-1);
    // A word that is no number is left alone.
    expect(inRange("No one", words)).toBe(-1);
  });
  it("reads 'a year' in an option or answer as 1 year (#2521)", () => {
    const a = ["Less than a year", "1-3 years", "3-5 years", "5+ years"];
    for (const t of ["0.5", "6 months", "Less than 1 year", "<1 year"]) expect(pickOne(t, a), t).toBe(0);
    expect(pickOne("2", a)).toBe(1);
    expect(pickOne("0.5", ["Under a year", "1-2 years"])).toBe(0);
    expect(pickOne("Less than a year", ["<1 year", "1-3 years"])).toBe(0);
    expect(pickOne("1", ["A year or less", "2-4 years"])).toBe(0);
    expect(pickOne("30 minutes", ["Less than an hour", "1-2 hours"])).toBe(-1);
    expect(pickOne("0.5 hours", ["Less than an hour", "1-2 hours"])).toBe(0);
    // A pay "a year" after a number is still the pay, not a band of one year.
    expect(pickOne("$150,000 a year", ["Under $100,000", "$100,000 - $149,999", "$150,000 - $199,999"])).toBe(2);
    expect(pickOne("$150k a year", ["Under $100,000", "$100,000 - $149,999", "$150,000 - $199,999"])).toBe(2);
  });
  it("reads days against weeks (#2523)", () => {
    const weeks = ["1 week", "2 weeks", "1 month"];
    expect(pickOne("14 days", weeks)).toBe(1);
    expect(pickOne("7 days", weeks)).toBe(0);
    expect(pickOne("2 weeks", ["7 days", "14 days", "30 days"])).toBe(1);
    expect(pickOne("10 days", ["Immediately", "1-2 weeks", "3-4 weeks"])).toBe(1);
  });
  it("reads a month as 30 days between days and months (#2708)", () => {
    const notice = ["Immediately", "2 weeks", "1 month", "2 months"];
    expect(pickOne("30 days", notice)).toBe(2);
    expect(pickOne("60 days", notice)).toBe(3);
    expect(pickOne("30 days", ["1 week", "2 weeks", "1 month"])).toBe(2);
    expect(pickOne("1 month", ["7 days", "14 days", "30 days"])).toBe(2);
    expect(pickOne("2 months", ["30 days", "60 days", "90 days"])).toBe(1);
    expect(pickOne("45 days", ["Less than 1 month", "1-2 months", "More than 2 months"])).toBe(1);
    // Days still never become years.
    expect(pickOne("365 days", ["Less than 1 year", "1 year", "More than 1 year"])).toBe(-1);
  });
  it("reads a month as 4 weeks between months and weeks (#2560)", () => {
    expect(pickOne("1 month", ["Immediately", "2 weeks", "4 weeks", "More than 4 weeks"])).toBe(2);
    expect(pickOne("4 weeks", ["Less than 1 month", "1 month", "2 months"])).toBe(1);
    expect(pickOne("2 months", ["1-4 weeks", "5-8 weeks", "9+ weeks"])).toBe(1);
    expect(pickOne("3 months", ["Up to 4 weeks", "4-12 weeks", "More than 12 weeks"])).toBe(1);
    // Years still convert through 52 weeks and 12 months.
    expect(pickOne("26 weeks", ["Less than 1 year", "1-2 years"])).toBe(0);
    expect(pickOne("18 months", ["0-1 years", "1-3 years"])).toBe(1);
  });
  it("reads a pay answer against pay bands (#2322)", () => {
    const bands = ["Under $100,000", "$100,000 - $149,999", "$150,000 - $199,999", "$200,000 or more"];
    for (const a of ["$150,000", "150000", "150,000", "$150k", "$150,000 per year", "$150,000.00", "$150k/yr", "USD 150,000", "150000 USD"]) expect(pickOne(a, bands), a).toBe(2);
    expect(pickOne("$95,000", bands)).toBe(0);
    expect(pickOne("$250,000", bands)).toBe(3);
    expect(sameOption("$160,000", bands)).toBe("$150,000 - $199,999");
    const k = ["$100k-$125k", "$125k-$150k", "$150k-$175k", "$175k+"];
    expect(pickOne("$160,000", k)).toBe(2);
    expect(pickOne("$190k", k)).toBe(3);
    // A boundary two bands share picks nothing, as for years.
    expect(inRange("$150,000", k)).toBe(-1);
    expect(pickOne("$60/hour", ["$40-$50/hr", "$51-$70/hr", "$71+/hr"])).toBe(1);
    expect(pickOne("$60/hour", ["$100k-$125k", "$125k+"])).toBe(-1);
  });
  it("reads a bound written after the number: '1 year or less', '$100,000 and under' (#2331)", () => {
    expect(pickOne("0.5", ["1 year or less", "2-4 years", "5+ years"])).toBe(0);
    expect(pickOne("1", ["2 years or fewer", "3-5 years", "6+ years"])).toBe(0);
    expect(pickOne("2", ["2 years or fewer", "3-5 years", "6+ years"])).toBe(0);
    expect(pickOne("4 years", ["2 years or fewer", "3-5 years", "6+ years"])).toBe(1);
    expect(pickOne("$80,000", ["$100,000 or less", "$100,001 - $150,000", "$150,001 and above"])).toBe(0);
    expect(pickOne("$90k", ["$100,000 and under", "$100,001 - $150,000"])).toBe(0);
    expect(pickOne("1", ["1 year or below", "2 or more years"])).toBe(0);
    expect(sameOption("0", ["1 year or less", "2-4 years"])).toBe("1 year or less");
    // A bound two options share still picks nothing.
    expect(inRange("2", ["2 years or less", "2-4 years"])).toBe(-1);
  });
  it("reads 'Within 2 weeks' as up to 2 weeks (#2583)", () => {
    const n = ["Immediately", "Within 2 weeks", "Within a month"];
    expect(pickOne("2 weeks", n)).toBe(1);
    expect(pickOne("1 week", n)).toBe(1);
    expect(pickOne("3 weeks", n)).toBe(2);
    expect(pickOne("1 month", n)).toBe(2);
    expect(pickOne("2 weeks", ["Immediately", "Within two weeks", "Within one month"])).toBe(1);
    expect(pickOne("1 month", ["Immediately", "Within 2 weeks", "Within 1 month"])).toBe(2);
    expect(sameOption("2 weeks", n)).toBe("Within 2 weeks");
    // Beyond every option, nothing.
    expect(pickOne("3 months", n)).toBe(-1);
  });
  it("reads <, >, <=, >=, ≤ and ≥ before a number as a bound (#2370)", () => {
    const y = ["<1 year", "1-3 years", "3-5 years", ">5 years"];
    expect(pickOne("0.5", y)).toBe(0);
    expect(pickOne("7 years", y)).toBe(3);
    expect(pickOne("2", y)).toBe(1);
    expect(pickOne("$90,000", ["< $100,000", "$100,000 - $150,000", "> $150,000"])).toBe(0);
    expect(pickOne("$200,000", ["< $100,000", "$100,000 - $150,000", "> $150,000"])).toBe(2);
    expect(pickOne("8", ["≤ 2 years", "3 - 5 years", "≥ 6 years"])).toBe(2);
    expect(pickOne("2", ["≤ 2 years", "3 - 5 years", "≥ 6 years"])).toBe(0);
    expect(pickOne("6", ["<= 2 years", "3-5 years", ">= 6 years"])).toBe(2);
    expect(pickOne("10", ["Under 5 years", "At least 5 years"])).toBe(1);
    // A bound still means what it says: 5 is not "> 5" and not "< 5".
    expect(inRange("5", ["<5 years", ">5 years"])).toBe(-1);
  });
  it("reads a pay answer in pounds, euros and other dollars against bands in the same currency (#2332)", () => {
    const gbp = ["£50,000 - £74,999", "£75,000 - £99,999", "£100,000+"];
    for (const a of ["£80,000", "80000 GBP", "GBP 80,000", "£80k", "80,000"]) expect(pickOne(a, gbp), a).toBe(1);
    expect(sameOption("£120,000", gbp)).toBe("£100,000+");
    const eur = ["Unter 50.000 €", "€50.000 - €69.999", "€70.000 - €89.999", "€90.000+"];
    for (const a of ["€75.000", "75.000 €", "75.000,00 €", "EUR 75,000", "€75k", "75000 EUR"]) expect(pickOne(a, eur), a).toBe(2);
    expect(pickOne("C$110,000", ["CA$100,000 - CA$124,999", "CA$125,000+"])).toBe(0);
    expect(pickOne("130000 CAD", ["C$100k-C$125k", "C$125k+"])).toBe(1);
    expect(pickOne("A$140,000", ["AUD 120,000 - 149,999", "AUD 150,000+"])).toBe(0);
    // The currency must agree when both name one.
    expect(inRange("$80,000", gbp)).toBe(-1);
    expect(inRange("£80,000", ["$75,000 - $99,999", "$100,000+"])).toBe(-1);
    expect(inRange("US$80,000", ["C$75,000 - C$99,999", "$75,000 - $99,999"])).toBe(1);
    // Years and other numbers keep their dots.
    expect(pickOne("1.5", ["Less than 1 year", "1-2 years", "3+ years"])).toBe(1);
  });
  it("reads a 'k' on the top end for both, and 'per annum' or 'annually' as per year (#2386)", () => {
    const k = ["$100-125k", "$125-150k", "$150-175k", "$175k+"];
    expect(inRange("$110,000", k)).toBe(0);
    expect(inRange("$140,000", k)).toBe(1);
    expect(inRange("$180k", k)).toBe(3);
    expect(inRange("$140,000", ["$100 to 125k", "$125 to 150k"])).toBe(1);
    const pa = ["£50,000 - £59,999 per annum", "£60,000 - £69,999 per annum", "£70,000+ per annum"];
    expect(inRange("£65,000", pa)).toBe(1);
    expect(inRange("£72,000", pa)).toBe(2);
    expect(inRange("$110,000", ["$100,000 - $125,000 annually", "$125,001 - $150,000 annually"])).toBe(0);
    expect(inRange("$110,000", ["$100,000 - $125,000 yearly", "$125,001 - $150,000 yearly"])).toBe(0);
    // Years keep their own reading: "1-2 years" is not 1k to 2k.
    expect(inRange("1.5", ["Less than 1 year", "1-2 years", "3+ years"])).toBe(1);
  });
  it("reads a hedged number as the number (#2487)", () => {
    const yrs = ["Less than 1 year", "1-3 years", "3-5 years", "5-10 years", "10+ years"];
    for (const [a, i] of [["about 4 years", 2], ["approximately 7 years", 3], ["around 12 years", 4], ["~4 years", 2], ["roughly 7", 3], ["Approx. 7 years", 3], ["4 years approx.", 2], ["7 years or so", 3], ["About 8 years of experience", 3]] as const)
      expect(pickOne(a, yrs), a).toBe(i);
    expect(sameOption("about 4 years", yrs)).toBe("3-5 years");
    expect(pickOne("About $150,000", ["Under $100,000", "$100,000 - $149,999", "$150,000 - $199,999"])).toBe(2);
    // "Nearly" and "almost" sit under the number, so they are left alone; a word that isn't a hedge reads nothing.
    expect(inRange("nearly 5 years", yrs)).toBe(-1);
    expect(inRange("Aboutface 4 years", yrs)).toBe(-1);
  });
  it("picks the option naming the same band in other words (#2447)", () => {
    expect(pickOne("Less than 1 year", ["<1 year", "1-2 years", "3+ years"])).toBe(0);
    expect(pickOne("<1 year", ["Less than 1 year", "1-2 years", "3+ years"])).toBe(0);
    expect(pickOne("More than 10 years", ["1-4 years", "5-9 years", "10+ years"])).toBe(2);
    expect(pickOne("10+ years", ["1-4 years", "5-9 years", "10 years or more"])).toBe(2);
    expect(pickOne("3 to 5 years", ["0-2 years", "3-5 years", "6+"])).toBe(1);
    expect(sameOption("3 to 5 years", ["0-2 years", "3-5 years", "6+"])).toBe("3-5 years");
    expect(sameOption("1 year or less", ["Up to 1 year", "2-4 years"])).toBe("Up to 1 year");
    expect(sameOption("$100,000 - $150,000", ["Under $100k", "$100k-$150k", "$150k+"])).toBe("$100k-$150k");
    // An exact band wins over one whose ends differ only in whether they count.
    expect(inRange("More than 10 years", ["10+ years", "Over 10 years"])).toBe(1);
    // A different band, other units or another currency pick nothing.
    expect(inRange("7+ years", ["0-2 years", "3-5 years", "6-9 years"])).toBe(-1);
    expect(inRange("3 to 5 months", ["0-2 years", "3-5 years"])).toBe(-1);
    expect(inRange("£100,000+", ["$50,000-$99,999", "$100,000+"])).toBe(-1);
  });
  it("picks the one option whose band holds the whole answer band (#2486)", () => {
    const yrs = ["Less than 1 year", "1-3 years", "3-5 years", "5-10 years", "10+ years"];
    expect(pickOne("15+ years", yrs)).toBe(4);
    expect(pickOne("20+ years", yrs)).toBe(4);
    expect(pickOne("12-15 years", yrs)).toBe(4);
    expect(pickOne("More than 15 years", yrs)).toBe(4);
    expect(pickOne("At least 12 years", yrs)).toBe(4);
    expect(sameOption("15+ years", yrs)).toBe("10+ years");
    expect(inRange("1-2 years", ["0-2 years", "3-5 years"])).toBe(0);
    // The tightest holder wins; a band that spills over every option's edge still picks nothing.
    expect(inRange("16-20 years", ["0-5", "6-10", "10+ years", "15+ years"])).toBe(3);
    expect(inRange("12-15 years", ["0-2", "3-5", "6-9", "10-14", "15+"])).toBe(-1);
    expect(inRange("15+ years", ["10-20 years", "20+ years"])).toBe(-1);
  });
  it("reads a percentage as a unit, and the tightest of nested bands wins (#2446)", () => {
    const bands = ["0-25%", "26-50%", "51-75%", "76-100%"];
    expect(pickOne("50%", bands)).toBe(1);
    expect(pickOne("50", bands)).toBe(1);
    expect(pickOne("50 percent", bands)).toBe(1);
    expect(sameOption("50%", bands)).toBe("26-50%");
    const upTo = ["0%", "Up to 25%", "Up to 50%", "More than 50%"];
    expect(pickOne("25%", upTo)).toBe(1);
    expect(pickOne("0%", upTo)).toBe(0);
    expect(pickOne("40%", upTo)).toBe(2);
    expect(pickOne("60%", upTo)).toBe(3);
    // A percent answer never lands on a years band.
    expect(inRange("50%", ["0-49 years", "50+ years"])).toBe(-1);
    // Nested years bands pick the tightest too; bands that only overlap still pick nothing.
    expect(inRange("1", ["Up to 1 year", "Up to 3 years", "Over 3 years"])).toBe(0);
    expect(inRange("10", ["6-10 years", "10+ years"])).toBe(-1);
  });
  it("reads only a number or a band: '7+ years' picks nothing, and '12' is never '1-2' (#1549)", () => {
    expect(inRange("7+ years", years)).toBe(-1);
    // A number word is the number since #2516, and "about" is the number itself since #2487.
    expect(inRange("About seven", years)).toBe(2);
    expect(pickOne("12 years", ["Less than 1 year", "1-2 years", "3-5 years", "6-10 years"])).toBe(-1);
  });
});

describe("pickOne: a degree answer on options named by level (#2626)", () => {
  it("picks the one option at the answer's level", () => {
    expect(pickOne("PhD", ["Bachelor's", "Master's", "Doctorate (PhD)"])).toBe(2);
    expect(pickOne("Bachelor's degree", ["BS/BA", "MS/MA", "PhD"])).toBe(0);
    expect(pickOne("Master's degree", ["BS/BA", "MS/MA", "PhD"])).toBe(1);
    expect(pickOne("Ph.D.", ["B.Sc.", "M.Sc.", "Doctorate"])).toBe(2);
    expect(pickOne("Doctorate", ["Bachelor's", "Master's", "PhD"])).toBe(2);
  });
  it("picks nothing when two options share the level, the degree is named or unfinished, or the list is no degree list", () => {
    expect(pickOne("Bachelor's degree", ["Bachelor of Arts", "Bachelor of Science", "Master's", "PhD"])).toBe(-1);
    expect(pickOne("Master's degree", ["Bachelor's", "MBA", "PhD"])).toBe(-1);
    expect(pickOne("PhD candidate", ["Bachelor's", "Master's", "Doctorate"])).toBe(-1);
    expect(pickOne("Bachelor's degree", ["Some college", "Master's", "Doctorate"])).toBe(-1);
    expect(pickOne("Master's degree", ["MA", "MS", "NY"])).toBe(-1);
    expect(pickOne("Master's degree", ["MA", "NY", "CA"])).toBe(-1);
  });
  it("lets a saved answer keep the option the filler picks", () => {
    expect(sameOption("PhD", ["Bachelor's", "Master's", "Doctorate (PhD)"])).toBe("Doctorate (PhD)");
  });
});

describe("pickOne: a named degree answer on options named by level (#2682)", () => {
  it("picks the option at the named degree's level", () => {
    expect(pickOne("MBA", ["Bachelor's Degree", "Master's Degree", "Doctorate"])).toBe(1);
    expect(pickOne("MBA", ["Bachelors", "Masters", "PhD"])).toBe(1);
    expect(pickOne("M.F.A.", ["Bachelor's", "Master's", "Doctorate"])).toBe(1);
    expect(pickOne("MFA in Interaction Design", ["Bachelor's", "Master's", "Doctorate"])).toBe(1);
    expect(pickOne("BFA", ["High school", "Bachelor's Degree", "Master's Degree"])).toBe(1);
    expect(pickOne("B.Eng.", ["BS/BA", "MS/MA", "PhD"])).toBe(0);
    expect(pickOne("MEng", ["BS/BA", "MS/MA", "PhD"])).toBe(1);
    expect(pickOne("MPH", ["Bachelor's", "Master's", "Doctorate"])).toBe(1);
    expect(pickOne("EdD", ["Bachelor's", "Master's", "Doctorate"])).toBe(2);
    expect(sameOption("MBA", ["Bachelor's Degree", "Master's Degree", "Doctorate"])).toBe("Master's Degree");
  });
  it("still never puts a generic answer on a named option, and leaves JD and MD alone", () => {
    expect(pickOne("Master's degree", ["Bachelor's", "MBA", "PhD"])).toBe(-1);
    expect(pickOne("MBA", ["Bachelor's", "MBA", "Master's", "PhD"])).toBe(1);
    expect(pickOne("MBA", ["Bachelor's", "MFA", "PhD"])).toBe(-1);
    expect(pickOne("JD", ["Bachelor's", "Master's", "Doctorate"])).toBe(-1);
    expect(pickOne("MD", ["Bachelor's", "Master's", "Doctorate"])).toBe(-1);
    expect(pickOne("MBA candidate", ["Bachelor's", "Master's", "Doctorate"])).toBe(-1);
    expect(pickOne("BFA and MFA", ["Bachelor's", "Master's", "Doctorate"])).toBe(-1);
    expect(degreeOf("MBA")).toBe(null);
    expect(degreeOf("MBA", true)).toBe("master");
  });
});

describe("pickOne: two options at the answer's degree level pick the one of its kind (#2815)", () => {
  it("matches arts to arts and science to science", () => {
    expect(pickOne("Bachelor of Arts", ["BA", "BS", "MA"])).toBe(0);
    expect(pickOne("BS", ["Bachelor of Science", "Bachelor of Arts", "Master's"])).toBe(0);
    expect(pickOne("B.Sc.", ["Bachelor of Arts", "Bachelor of Science", "Master's"])).toBe(1);
    expect(pickOne("Master of Science", ["BA", "BS", "MA", "MS", "PhD"])).toBe(3);
    expect(pickOne("MA", ["Bachelor of Arts", "Bachelor of Science", "Master of Arts", "Master of Science"])).toBe(2);
    expect(pickOne("Bachelor of Science in Computer Science", ["BA", "BS", "MS"])).toBe(1);
  });
  it("still picks nothing for a plain level, a fine arts degree or a state list", () => {
    expect(pickOne("Bachelor's degree", ["BA", "BS", "MA"])).toBe(-1);
    expect(pickOne("Bachelor's degree", ["Bachelor of Arts", "Bachelor of Science", "Master's"])).toBe(-1);
    expect(pickOne("BFA", ["Bachelor of Arts", "Bachelor of Science", "Master's"])).toBe(-1);
    expect(pickOne("Master of Arts", ["MA", "MS", "NY"])).toBe(-1);
    expect(pickOne("Bachelor of Arts", ["BS/BA", "BS", "MS"])).toBe(-1);
  });
});

describe("pickOne: a start-now answer in other words (#2632)", () => {
  it("picks the one option that says start now", () => {
    expect(pickOne("Immediately", ["ASAP", "Within 2 weeks", "Within a month"])).toBe(0);
    expect(pickOne("Immediately", ["Available immediately", "Within 2 weeks", "Within a month"])).toBe(0);
    expect(pickOne("Immediately", ["Immediate", "2 weeks", "1 month"])).toBe(0);
    expect(pickOne("ASAP", ["Immediately", "2 weeks", "1 month"])).toBe(0);
    expect(pickOne("A.S.A.P.", ["Immediately", "2 weeks", "1 month"])).toBe(0);
    expect(pickOne("As soon as possible", ["Immediately", "2 weeks", "1 month"])).toBe(0);
    expect(pickOne("Right away", ["2 weeks", "As soon as possible"])).toBe(1);
  });
  it("picks nothing for other answers, two start-now options, or options that only mention it", () => {
    expect(pickOne("Immediately", ["0 weeks", "2 weeks", "4 weeks"])).toBe(-1);
    expect(pickOne("Immediately", ["None", "2 weeks", "1 month"])).toBe(-1);
    expect(pickOne("Immediately", ["ASAP", "Now", "2 weeks"])).toBe(-1);
    expect(pickOne("Immediately", ["Not immediately", "2 weeks"])).toBe(-1);
    expect(pickOne("2 weeks", ["ASAP", "Within 2 weeks"])).toBe(1);
    expect(sameMeaning("Now hiring", ["Now", "Later"])).toBe(-1);
  });
  it("lets a saved answer keep the option the filler picks", () => {
    expect(sameOption("Immediately", ["ASAP", "Within 2 weeks"])).toBe("ASAP");
  });
});

describe("pickOne: a work mode in other words (#2633)", () => {
  it("picks the one option with the same work mode", () => {
    expect(pickOne("Remote", ["Fully Remote", "Hybrid", "In office"])).toBe(0);
    expect(pickOne("Remote", ["100% remote", "Hybrid", "On-site"])).toBe(0);
    expect(pickOne("Remote", ["Work from home", "Hybrid", "Office"])).toBe(0);
    expect(pickOne("On-site", ["In office", "Hybrid", "Remote"])).toBe(0);
    expect(pickOne("On-site", ["In-person", "Hybrid", "Remote"])).toBe(0);
    expect(pickOne("In office", ["On-site", "Remote"])).toBe(0);
    expect(pickOne("Fully remote", ["Remote", "Hybrid"])).toBe(0);
  });
  it("leaves hybrid, open choices and two remote options alone", () => {
    expect(pickOne("Hybrid", ["Remote", "Hybrid (2-3 days in office)", "On-site"])).toBe(1);
    expect(pickOne("Remote", ["Remote (US)", "Remote (EU)", "Hybrid"])).toBe(-1);
    expect(pickOne("Work from home", ["Fully remote", "100% remote", "Hybrid"])).toBe(-1);
    expect(pickOne("Open to all", ["Remote", "Hybrid", "On-site"])).toBe(-1);
  });
  it("lets a saved answer keep the option the filler picks", () => {
    expect(sameOption("Remote", ["Fully remote", "Hybrid", "On-site"])).toBe("Fully remote");
  });
});

describe("pickOne: an old name in an option's brackets (#2818)", () => {
  it("picks the option that names the answer as its former name", () => {
    expect(pickOne("Twitter", ["LinkedIn", "X (formerly Twitter)", "Indeed"])).toBe(1);
    expect(pickOne("Twitter", ["LinkedIn", "X (Formerly known as Twitter)"])).toBe(1);
    expect(pickOne("Facebook", ["Meta (previously Facebook)", "Instagram"])).toBe(0);
    expect(pickOne("Facebook", ["Meta (f.k.a. Facebook)", "Instagram"])).toBe(0);
    expect(pickOne("Hired", ["LinkedIn", "Vettery (aka Hired)"])).toBe(1);
  });
  it("still picks nothing when two options name it", () => {
    expect(pickOne("Twitter", ["X (formerly Twitter)", "Social media (Twitter, Facebook)"])).toBe(-1);
  });
});

describe("pickOne: an answer listed in an option's parentheses (#2634)", () => {
  it("picks the one option that lists the answer", () => {
    expect(pickOne("LinkedIn", ["Job board (LinkedIn, Indeed, etc.)", "Referral", "Company website"])).toBe(0);
    expect(pickOne("Indeed", ["Online job board (e.g. Indeed, Glassdoor)", "Referral"])).toBe(0);
    expect(pickOne("Twitter", ["Job board (Indeed)", "Social media (LinkedIn/Twitter)"])).toBe(1);
    expect(pickOne("Glassdoor", ["Job sites (such as Indeed or Glassdoor)", "Other"])).toBe(0);
  });
  it("picks nothing when two options list it, the answer is short or generic, or only part of an item", () => {
    expect(pickOne("LinkedIn", ["Job board (LinkedIn, Indeed)", "Social media (LinkedIn, Twitter)"])).toBe(-1);
    expect(pickOne("Other", ["Job board (Indeed, other)", "Referral"])).toBe(-1);
    expect(pickOne("Yes", ["Referral (yes, from an employee)", "No"])).toBe(-1);
    expect(pickOne("Linked", ["Job board (LinkedIn, Indeed)", "Referral"])).toBe(-1);
    expect(listedIn("Indeed", ["Indeed", "Referral"])).toBe(-1);
  });
  it("leaves an exact option first", () => {
    expect(pickOne("LinkedIn", ["Job board (LinkedIn, Indeed)", "LinkedIn", "Referral"])).toBe(1);
  });
  it("lets a saved answer keep the option the filler picks", () => {
    expect(sameOption("LinkedIn", ["Job board (LinkedIn, Indeed, etc.)", "Referral"])).toBe("Job board (LinkedIn, Indeed, etc.)");
  });
});

describe("pickOne: an answer on one side of a slash in an option (#2638)", () => {
  it("picks the one option that names the answer beside a slash", () => {
    expect(pickOne("Permanent resident", ["US Citizen", "Green Card Holder / Permanent Resident", "H1B"])).toBe(1);
    expect(pickOne("Permanent Resident", ["U.S. Citizen/Permanent Resident", "Visa holder"])).toBe(0);
    expect(pickOne("Green card holder", ["US Citizen", "Green Card Holder / Permanent Resident (I-551)"])).toBe(1);
    expect(sameOption("Permanent resident", ["US Citizen", "Green Card Holder / Permanent Resident"])).toBe("Green Card Holder / Permanent Resident");
  });
  it("picks nothing when two options name it, or the answer is short or only part of a side", () => {
    expect(pickOne("Permanent Resident", ["Citizen / Permanent Resident", "Asylee / Permanent Resident"])).toBe(-1);
    expect(pickOne("2", ["1/2 time", "Full time"])).toBe(-1);
    expect(pickOne("Permanent", ["Green Card Holder / Permanent Resident", "Visa holder"])).toBe(-1);
    expect(pickOne("No", ["Yes / Maybe", "Never / No"])).toBe(-1);
  });
  it("leaves an exact option first", () => {
    expect(pickOne("Permanent Resident", ["Citizen / Permanent Resident", "Permanent Resident"])).toBe(1);
  });
});

describe("pickOne: an answer on one side of a spaced dash or a colon in an option (#2780)", () => {
  it("picks the one option that names the answer after a code or a category", () => {
    expect(pickOne("California", ["CA - California", "NY - New York", "TX - Texas"])).toBe(0);
    expect(pickOne("Indeed", ["Job Board - Indeed", "Job Board - LinkedIn", "Referral"])).toBe(0);
    expect(pickOne("LinkedIn", ["Social Media: LinkedIn", "Social Media: Twitter"])).toBe(0);
    expect(pickOne("Glassdoor", ["Online – Glassdoor", "Online – Indeed"])).toBe(0);
    expect(sameOption("California", ["CA - California", "NY - New York"])).toBe("CA - California");
  });
  it("never splits a hyphen inside a word, and picks nothing when two options name it or the answer is short", () => {
    expect(listedIn("Remote", ["Non-remote", "Hybrid"])).toBe(-1);
    expect(listedIn("Time", ["Full-time", "Part-time"])).toBe(-1);
    expect(listedIn("Texas", ["Austin - Texas", "Dallas - Texas"])).toBe(-1);
    expect(listedIn("No", ["Yes - I agree", "No - I do not agree"])).toBe(-1);
    expect(listedIn("Job Board", ["Job Board - Indeed", "Referral"])).toBe(0);
  });
  it("leaves an exact option first", () => {
    expect(pickOne("Indeed", ["Job Board - Indeed", "Indeed"])).toBe(1);
  });
});

describe("pickOne: an answer on one side of a short 'or' in an option (#2762)", () => {
  it("picks the one option that names the answer beside 'or'", () => {
    expect(pickOne("Fluent", ["Beginner", "Intermediate", "Advanced", "Native or fluent"])).toBe(3);
    expect(pickOne("High school diploma", ["High school diploma or GED", "Some college"])).toBe(0);
    expect(listedIn("Bilingual", ["Basic", "Native or bilingual"])).toBe(1);
  });
  it("leaves a sentence with 'or' alone, and a short or shared answer", () => {
    expect(listedIn("Canada", ["I am authorized to work in the US or Canada", "I need a visa"])).toBe(-1);
    expect(listedIn("Fluent", ["Native or fluent", "Fluent or advanced"])).toBe(-1);
    expect(listedIn("No", ["Yes or no", "Maybe"])).toBe(-1);
  });
});

describe("pickOne: a US time zone in other words (#2640)", () => {
  it("picks the one option that names the same zone", () => {
    expect(pickOne("ET", ["Pacific Time (PT)", "Mountain Time (MT)", "Central Time (CT)", "Eastern Time (ET)"])).toBe(3);
    expect(pickOne("Eastern Time", ["PST", "CST", "EST"])).toBe(2);
    expect(pickOne("EST", ["Eastern Standard Time", "Pacific Standard Time"])).toBe(0);
    expect(pickOne("Eastern Time (ET)", ["PT", "MT", "CT", "ET"])).toBe(3);
    expect(pickOne("America/New_York", ["(GMT-05:00) Eastern Time (US & Canada)", "(GMT-08:00) Pacific Time (US & Canada)"])).toBe(0);
    expect(pickOne("Pacific", ["Eastern (UTC-5)", "Pacific (UTC-8)"])).toBe(1);
    expect(pickOne("Hawaii", ["HST", "AKST", "PST"])).toBe(0);
    expect(sameOption("PT", ["Eastern Time (ET)", "Pacific Time (PT)"])).toBe("Pacific Time (PT)");
  });
  it("picks nothing for a zone with the wrong offset, or two options in one zone", () => {
    expect(pickOne("Eastern", ["Pacific (UTC-5)", "Central (UTC-6)"])).toBe(-1);
    expect(pickOne("ET", ["EST", "EDT", "PST"])).toBe(-1);
    expect(pickOne("CT", ["Connecticut", "New York"])).toBe(0);
  });
});

describe("pickOne: a decline answer in other words (#2644)", () => {
  it("picks the one option that declines", () => {
    expect(pickOne("Prefer not to say", ["Yes", "No", "I don't wish to answer"])).toBe(2);
    expect(pickOne("Prefer not to say", ["Yes", "No", "Decline to self-identify"])).toBe(2);
    expect(pickOne("I don't wish to answer", ["Yes", "No", "Prefer not to say"])).toBe(2);
    expect(pickOne("I don’t wish to answer", ["He/him", "She/her", "I'd rather not say"])).toBe(2);
    expect(pickOne("Decline to answer", ["Male", "Female", "Prefer not to disclose"])).toBe(2);
    expect(pickOne("Decline", ["18-24", "25-34", "I choose not to disclose"])).toBe(2);
    expect(pickOne("I prefer not to answer.", ["Yes", "No", "Decline to state"])).toBe(2);
  });
  it("picks nothing for other answers, two decline options, or options that only mention it", () => {
    expect(sameMeaning("No", ["Yes", "Prefer not to say"])).toBe(-1);
    expect(pickOne("Prefer not to say", ["Yes", "Decline to answer", "I don't wish to answer"])).toBe(-1);
    expect(pickOne("Prefer not to say", ["Yes", "No", "I prefer not to say why"])).toBe(-1);
    expect(sameMeaning("Declined offer", ["Decline", "Accept"])).toBe(-1);
    expect(sameMeaning("Prefer not to relocate", ["Prefer not to say", "Yes"])).toBe(-1);
  });
  it("lets a saved answer keep the option the filler picks", () => {
    expect(sameOption("Prefer not to say", ["Yes", "No", "I don't wish to answer"])).toBe("I don't wish to answer");
  });
});

describe("pickOne: an unfinished degree never picks the finished one (#3037)", () => {
  const levels = ["High School Diploma or GED", "Some college", "Associate's Degree", "Bachelor's Degree", "Master's Degree", "Doctorate"];
  it("leaves a degree not held yet for them", () => {
    for (const a of ["Bachelor's degree (incomplete)", "Bachelor's degree, expected May 2027", "Bachelor's degree candidate", "Master's degree - not completed", "Master's (unfinished)", "Bachelor's degree (uncompleted)"])
      expect(pickOne(a, levels), a).toBe(-1);
  });
  it("still picks an option that says the same", () => {
    expect(pickOne("Some college, no degree", levels)).toBe(1);
    expect(pickOne("Bachelor's degree (in progress)", [...levels, "Bachelor's degree (in progress)"])).toBe(6);
    expect(pickOne("Bachelor's degree, expected 2027", ["Bachelor's Degree", "Bachelor's degree, expected 2027"])).toBe(1);
    expect(pickOne("PhD candidate", ["Master's", "PhD", "PhD candidate"])).toBe(2);
  });
  it("leaves finished degrees as they were", () => {
    expect(pickOne("Bachelor's degree", levels)).toBe(3);
    expect(pickOne("Master of Fine Arts", levels)).toBe(4);
    expect(pickOne("Bachelor's degree, completed 2015", levels)).toBe(3);
  });
});

describe("pickOne: JD and MD on a professional degree option (#3039)", () => {
  const levels = ["Bachelor's Degree", "Master's Degree", "Doctorate (PhD, EdD)", "Professional Degree (JD, MD)", "Other"];
  it("picks the option that lists them", () => {
    for (const a of ["JD", "MD", "J.D.", "M.D.", "Juris Doctor", "Doctor of Medicine", "jd"]) expect(pickOne(a, levels), a).toBe(3);
    expect(pickOne("JD", ["Bachelor's", "Professional degree (e.g. J.D., M.D., DDS)"])).toBe(1);
    expect(pickOne("MD", ["Bachelor's", "JD/MD", "PhD"])).toBe(1);
  });
  it("leaves other short answers alone", () => {
    expect(listedIn("US", ["Other (US, CA)", "Europe"])).toBe(-1);
    expect(listedIn("JD", ["Bachelor's", "Master's"])).toBe(-1);
    expect(listedIn("MD", ["Professional (JD, MD)", "Maryland (MD)"])).toBe(-1);
  });
});

describe("pickOne: a degree named by its years (#2776)", () => {
  const workday = ["High School or equivalent", "2 Year Degree", "4 Year Degree", "Master's Degree", "Doctorate"];
  it("reads a 4-year degree as a bachelor's and a 2-year degree as an associate's", () => {
    expect(pickOne("Bachelor's degree", workday)).toBe(2);
    expect(pickOne("BS", workday)).toBe(2);
    expect(pickOne("Associate's degree", workday)).toBe(1);
    expect(pickOne("Bachelor's degree", ["High school", "Some college", "4-year degree", "Graduate degree"])).toBe(2);
    expect(pickOne("Bachelor's", ["Two-year college degree", "Four-year college degree", "Master's"])).toBe(1);
    expect(degreeOf("4-yr university degree")).toBe("bachelor");
    expect(degreeOf("Bachelor's or equivalent 4-year degree")).toBe("bachelor");
  });
  it("leaves years of experience alone", () => {
    expect(degreeOf("4 years")).toBe(null);
    expect(degreeOf("2 years of college")).toBe(null);
    expect(degreeOption("Bachelor's degree", ["0-2 years", "2-4 years", "4 years or more"])).toBe(-1);
  });
});

describe("pickOne: an associate or high school answer on options named by level (#2645)", () => {
  it("picks the one option at that level", () => {
    expect(pickOne("Associate's degree", ["High School", "Associate Degree", "Bachelor's Degree"])).toBe(1);
    expect(pickOne("Associate of Arts", ["High School", "Associate's", "Bachelor's"])).toBe(1);
    expect(pickOne("AA", ["High School", "Associate's", "Bachelor's"])).toBe(1);
    expect(pickOne("High school diploma", ["High School or equivalent", "Bachelor's", "Master's"])).toBe(0);
    expect(pickOne("GED", ["High school or equivalent", "Associate's", "Bachelor's"])).toBe(0);
    expect(pickOne("Secondary school", ["High School", "Bachelor's", "Master's"])).toBe(0);
    expect(pickOne("HS Diploma", ["High school", "Bachelor's degree"])).toBe(0);
  });
  it("picks nothing when unfinished, post-secondary or off a degree list", () => {
    expect(pickOne("Some high school", ["High School", "Bachelor's", "Master's"])).toBe(-1);
    expect(degreeOf("Post-secondary certificate")).toBe(null);
    expect(degreeOf("Postsecondary diploma")).toBe(null);
    expect(degreeOption("Associate", ["Intern", "Associate Manager", "Director"])).toBe(-1);
    expect(degreeOption("High school", ["High school", "Some college"])).toBe(-1);
  });
  it("reads a level below one as no level (#2995)", () => {
    const list = ["Less than high school", "High school or equivalent", "Some college", "Associate degree", "Bachelor's degree", "Master's degree", "Doctoral degree", "Professional degree (JD, MD)"];
    expect(pickOne("High school diploma", list)).toBe(1);
    expect(pickOne("GED", list)).toBe(1);
    expect(pickOne("Bachelor's degree", list)).toBe(4);
    expect(degreeOf("Less than high school")).toBe(null);
    expect(degreeOf("Below high school")).toBe(null);
    expect(degreeOf("Did not complete high school")).toBe(null);
    expect(degreeOf("Bachelor's degree")).toBe("bachelor");
  });
  it("reads undergraduate, postgraduate and graduate degree options (#2996)", () => {
    const uk = ["Secondary School", "Undergraduate", "Postgraduate", "PhD"];
    expect(pickOne("Bachelor's degree", uk)).toBe(1);
    expect(pickOne("Master's degree", uk)).toBe(2);
    expect(pickOne("MBA", uk)).toBe(2);
    expect(pickOne("PhD", uk)).toBe(3);
    expect(pickOne("Master's degree", ["High School", "College Diploma", "University Degree", "Graduate Degree"])).toBe(3);
    const above = ["Grade 12", "Undergraduate degree", "Master's or above"];
    expect(pickOne("Bachelor's degree", above)).toBe(1);
    expect(pickOne("Master's degree", above)).toBe(2);
    expect(pickOne("Master's degree", ["Undergraduate", "Graduate", "Doctorate"])).toBe(1);
    // A level named outright wins over one read from a stage.
    expect(pickOne("Master's degree", ["Bachelor's Degree", "Master's Degree", "Postgraduate certificate"])).toBe(1);
    // Only on the option side: a stage answer is no level.
    expect(degreeOf("Graduate degree", true)).toBe(null);
    expect(degreeOf("High school graduate")).toBe("highschool");
    expect(pickOne("Some undergraduate", uk)).toBe(-1);
  });
  it("reads Yes or No on a statement beside its negation (#2997)", () => {
    expect(pickOne("No", ["I will require sponsorship", "I will not require sponsorship"])).toBe(1);
    expect(pickOne("Yes", ["I will require sponsorship", "I will not require sponsorship"])).toBe(0);
    expect(pickOne("No", ["I do require sponsorship", "I do not require sponsorship"])).toBe(1);
    expect(pickOne("No", ["Require sponsorship", "Do not require sponsorship"])).toBe(1);
    expect(pickOne("No", ["I won’t require sponsorship", "I will require sponsorship"])).toBe(0);
    expect(pickOne("Yes", ["I am authorized to work in the US", "I am not authorized to work in the US", "Prefer not to say"])).toBe(0);
    expect(pickOne("No", ["I'm authorized to work in the US.", "I'm not authorized to work in the US."])).toBe(1);
    // Only a statement and its own negation: different statements, or two pairs, pick nothing.
    expect(negationOption("Yes", ["I am authorized", "I will not require sponsorship"])).toBe(-1);
    expect(negationOption("No", ["I am authorized", "I am not authorized", "I require sponsorship", "I do not require sponsorship"])).toBe(-1);
    expect(negationOption("Maybe", ["I will relocate", "I will not relocate"])).toBe(-1);
    // An option that starts with the answer still wins (#2881).
    expect(pickOne("No", ["I will require sponsorship", "I will not require sponsorship", "No preference"])).toBe(2);
  });
  it("lets a saved answer keep the option the filler picks", () => {
    expect(sameOption("Associate's degree", ["High School", "Associate Degree", "Bachelor's Degree"])).toBe("Associate Degree");
  });
});

describe("pickOne: a Yes or No answer on consent options (#2646)", () => {
  it("picks the option that agrees or declines", () => {
    expect(pickOne("Yes", ["I agree", "I do not agree"])).toBe(0);
    expect(pickOne("No", ["I agree", "I do not agree"])).toBe(1);
    expect(pickOne("Yes", ["Disagree", "Agree"])).toBe(1);
    expect(pickOne("No", ["Agree", "Disagree"])).toBe(1);
    expect(pickOne("Yes", ["I accept", "I don’t accept"])).toBe(0);
    expect(pickOne("No", ["I accept", "I don’t accept"])).toBe(1);
    expect(pickOne("Yes", ["Decline", "Accept"])).toBe(1);
    expect(pickOne("No", ["Accept", "Decline"])).toBe(1);
    expect(pickOne("Yes", ["I consent.", "I do not consent."])).toBe(0);
    expect(pickOne("Yes", ["I acknowledge"])).toBe(0);
  });
  it("needs the whole option to agree", () => {
    expect(pickOne("Yes", ["I agree to receive texts about other jobs", "Not now"])).toBe(-1);
    expect(pickOne("No", ["I agree", "Somewhat agree"])).toBe(-1);
    expect(pickOne("Maybe", ["I agree", "I do not agree"])).toBe(-1);
  });
});

describe("pickOne: a saved consent answer on Yes and No (#3032)", () => {
  it("reads a consent word as Yes or No", () => {
    for (const a of ["I agree", "I accept", "I consent", "Agreed", "Accepted", "I acknowledge"]) expect(pickOne(a, ["Yes", "No"]), a).toBe(0);
    for (const a of ["I do not agree", "I don't consent", "I decline", "Declined"]) expect(pickOne(a, ["Yes", "No"]), a).toBe(1);
    expect(pickOne("I agree", ["Accept", "Decline"])).toBe(0);
    expect(pickOne("I agree", ["Y", "N"])).toBe(0);
  });
  it("reads 'Yes, I agree' as the agree option", () => {
    expect(pickOne("Yes, I agree", ["I agree", "I disagree"])).toBe(0);
    expect(pickOne("Yes - I accept", ["Yes", "No"])).toBe(0);
    expect(pickOne("No, I do not consent", ["I consent.", "I do not consent."])).toBe(1);
  });
  it("leaves an answer that says both, and an option that starts with it", () => {
    expect(pickOne("No, I agree", ["I agree", "I do not agree"])).toBe(-1);
    expect(pickOne("I agree", ["I agree to the terms", "I do not agree"])).toBe(0);
    expect(pickOne("I agree", ["Strongly agree", "Agree", "Disagree"])).toBe(1);
    expect(pickOne("I understand the risks", ["Yes", "No"])).toBe(-1);
  });
});

describe("pickOne: a short yes or no in other words on Yes and No (#3083)", () => {
  const yes = ["I do", "I will", "I am", "I have", "I can", "Absolutely", "Of course", "Definitely", "Certainly", "Yep", "Yeah", "Correct", "I do.", "Yes, I do", "Absolutely!"];
  const no = ["I don't", "I do not", "I won't", "I will not", "I am not", "I'm not", "I have not", "I cannot", "I can't", "Definitely not", "Absolutely not", "Of course not", "Not at all", "Nope", "No, I don't"];
  it.each(yes)("reads %s as Yes", (a) => {
    expect(pickOne(a, ["Yes", "No"])).toBe(0);
    expect(pickOne(a, ["Y", "N"])).toBe(0);
  });
  it.each(no)("reads %s as No", (a) => {
    expect(pickOne(a, ["Yes", "No"])).toBe(1);
    expect(pickOne(a, ["True", "False"])).toBe(1);
  });
  it("leaves an answer that says both, and an option that starts with it", () => {
    expect(consentSaid("Yes, I don't")).toBeNull();
    expect(consentSaid("No, I do")).toBeNull();
    expect(pickOne("I don't", ["I do", "I don't"])).toBe(1);
    expect(pickOne("I do", ["Yes, I do", "No"])).toBe(0);
    expect(pickOne("I am not", ["I am authorized", "I am not authorized"])).toBe(1);
  });
});

describe("pickOne: 'Not at this time', 'Never' and 'Sure' on Yes and No (#3087)", () => {
  const yes = ["Sure", "Sure!", "Affirmative", "Yes, sure"];
  const no = ["Not at this time", "Not at this time.", "Not right now", "Not currently", "Not presently", "Not at the moment", "Not now", "Not yet", "Never", "Not now or in the future", "Not now, or in the future", "Not now nor in the future", "Not currently or in the future", "No, never", "No, not currently"];
  it.each(yes)("reads %s as Yes", (a) => {
    expect(pickOne(a, ["Yes", "No"])).toBe(0);
    expect(pickOne(a, ["Y", "N"])).toBe(0);
  });
  it.each(no)("reads %s as No", (a) => {
    expect(pickOne(a, ["Yes", "No"])).toBe(1);
    expect(pickOne(a, ["True", "False"])).toBe(1);
  });
  it("keeps an option that says it, and an answer that says both", () => {
    expect(pickOne("Not at this time", ["Yes", "Not at this time", "No"])).toBe(1);
    expect(pickOne("Not yet", ["Not yet, but within a year", "No"])).toBe(0);
    expect(consentSaid("Yes, never")).toBeNull();
    expect(consentSaid("Not sure")).toBeNull();
    expect(consentSaid("Not in the future")).toBeNull();
  });
});

describe("pickOne: a written-out location on a State or Country list (#3088)", () => {
  const states = ["Alabama", "New York", "Texas", "Washington", "District of Columbia"];
  const codes = ["AL", "NY", "TX", "WA", "DC"];
  const countries = ["United States", "Canada", "United Kingdom", "Germany", "Mexico"];
  it.each([
    ["Austin, TX", "Texas"],
    ["Austin, Texas", "Texas"],
    ["Austin, Texas, USA", "Texas"],
    ["Brooklyn, New York", "New York"],
    ["Seattle, WA 98101", "Washington"],
    ["Seattle, WA 98101-1234", "Washington"],
    ["Washington, DC", "District of Columbia"],
  ])("reads %s as %s on a State list", (a, want) => {
    expect(states[pickOne(a, states)]).toBe(want);
    expect(codes[pickOne(a, codes)]).toBe(codes[states.indexOf(want)]);
  });
  it.each([
    ["Toronto, ON, Canada", "Canada"],
    ["Toronto, ON M5V 2T6, Canada", "Canada"],
    ["Ontario, Canada", "Canada"],
    ["London, UK", "United Kingdom"],
    ["Berlin, Germany", "Germany"],
    ["Austin, Texas, USA", "United States"],
    ["Austin, TX, United States", "United States"],
  ])("reads %s as %s on a Country list", (a, want) => {
    expect(countries[pickOne(a, countries)]).toBe(want);
  });
  it("leaves a city list to the city rule, and picks nothing without a place", () => {
    expect(pickOne("Austin, TX", ["Austin", "Dallas", "Remote"])).toBe(0);
    expect(pickOne("New York, NY", ["New York City", "San Francisco"])).toBe(0);
    expect(partOption("Austin", states)).toBe(-1);
    expect(partOption("Austin, TX", countries)).toBe(-1);
    expect(partOption("Yes, of course", states)).toBe(-1);
  });
});

describe("pickOne: a Yes or No answer on long consent options (#2650)", () => {
  it("picks the long consent option beside its no", () => {
    const deliveroo = ["I consent to Deliveroo retaining my CV", "I do not consent"];
    expect(pickOne("Yes", deliveroo)).toBe(0);
    expect(pickOne("No", deliveroo)).toBe(1);
    expect(pickOne("Yes", ["I do not agree to the terms", "I agree to the terms"])).toBe(1);
    expect(pickOne("No", ["I agree to the terms", "I do not agree to the terms"])).toBe(1);
  });
  it("picks 'I do not acknowledge' or 'I do not understand' for No", () => {
    expect(pickOne("Yes", ["I acknowledge", "I do not acknowledge"])).toBe(0);
    expect(pickOne("No", ["I acknowledge", "I do not acknowledge"])).toBe(1);
    expect(pickOne("No", ["I understand", "I don’t understand"])).toBe(1);
  });
  it("picks nothing unless each side is one option", () => {
    expect(pickOne("Yes", ["I agree to the terms", "I agree to receive texts", "I do not agree"])).toBe(-1);
    expect(pickOne("Yes", ["I agree to receive texts about other jobs", "Not now"])).toBe(-1);
    expect(pickOne("No", ["I agree to receive texts about other jobs", "Not now"])).toBe(-1);
  });
});

describe("pickOne: 'I have read and agree' is a yes (#2709)", () => {
  it("picks the read-and-agree option for Yes, its no for No", () => {
    expect(pickOne("Yes", ["I have read and agree", "I do not agree"])).toBe(0);
    expect(pickOne("No", ["I have read and agree", "I do not agree"])).toBe(1);
    expect(pickOne("Yes", ["I have read and understood the privacy policy", "I do not agree"])).toBe(0);
    expect(pickOne("Yes", ["I do not accept", "I have read, and accept the terms"])).toBe(1);
  });
  it("takes a plain No as the no side when no option says it at length", () => {
    expect(pickOne("Yes", ["I have read and understand", "No"])).toBe(0);
    expect(pickOne("Yes", ["I agree to the terms", "No"])).toBe(0);
  });
  it("still picks nothing for a list of statements", () => {
    expect(pickOne("Yes", ["I have read and agree", "I agree to receive texts", "No"])).toBe(-1);
    expect(pickOne("Yes", ["I agree to receive texts about other jobs", "Not now"])).toBe(-1);
  });
});

describe("pickOne: a source answer in other words (#2683)", () => {
  it("picks the one option that names the same source", () => {
    expect(pickOne("Referral", ["Employee referral", "Job board", "Other"])).toBe(0);
    expect(pickOne("Employee referral", ["Referral", "Job board", "Other"])).toBe(0);
    expect(pickOne("Referred by an employee", ["LinkedIn", "Referral", "Other"])).toBe(1);
    expect(pickOne("Referral", ["LinkedIn", "Referred by a friend", "Other"])).toBe(1);
    expect(pickOne("Company website", ["Careers page", "LinkedIn", "Other"])).toBe(0);
    expect(pickOne("Careers page", ["LinkedIn", "Company website", "Other"])).toBe(1);
    expect(pickOne("Company's website", ["Job board", "Career site", "Other"])).toBe(1);
    expect(pickOne("Our website", ["Indeed", "Company careers page"])).toBe(1);
    expect(sameOption("Referral", ["Employee referral", "Job board"])).toBe("Employee referral");
  });
  it("picks nothing for two matching options or a different source", () => {
    expect(pickOne("Referral", ["Employee referral", "Friend referral", "Other"])).toBe(-1);
    expect(pickOne("Referral", ["Recruiter", "Agency referral", "Other"])).toBe(-1);
    expect(pickOne("Company website", ["Careers page", "Our website", "LinkedIn"])).toBe(-1);
    expect(pickOne("Company website", ["Job board website", "LinkedIn", "Other"])).toBe(-1);
    expect(sameMeaning("Website", ["Careers page", "LinkedIn"])).toBe(-1);
  });
});

describe("pickOne: a US citizen answer in other words (#2720)", () => {
  it("picks the one option that says US citizen", () => {
    expect(pickOne("I am a U.S. citizen", ["U.S. Citizen", "Green card holder", "Visa holder"])).toBe(0);
    expect(pickOne("US Citizen", ["Citizen of the United States", "Permanent resident"])).toBe(0);
    expect(pickOne("United States citizen", ["Visa holder", "U.S. Citizen"])).toBe(1);
    expect(pickOne("American citizen", ["US citizen", "Other"])).toBe(0);
    expect(pickOne("U.S. Citizen", ["Citizen of the United States of America", "Other"])).toBe(0);
    expect(pickOne("I'm a US citizen", ["U.S. Citizen", "U.S. Citizen or Permanent Resident", "Other"])).toBe(0);
    expect(pickOne("US citizenship", ["Citizen of the USA", "Work visa"])).toBe(0);
    expect(sameOption("I am a U.S. citizen", ["U.S. Citizen", "Visa holder"])).toBe("U.S. Citizen");
  });
  it("picks nothing for a different status or two matching options", () => {
    expect(pickOne("US citizen", ["U.S. Citizen or Permanent Resident", "Visa holder"])).toBe(-1);
    expect(pickOne("US citizen", ["Non-US citizen", "Other"])).toBe(-1);
    expect(pickOne("I am a US citizen", ["U.S. Citizen", "Citizen of the United States"])).toBe(-1);
    expect(pickOne("Canadian citizen", ["U.S. Citizen", "Other"])).toBe(-1);
    expect(sameMeaning("Citizen", ["U.S. Citizen", "Other"])).toBe(-1);
  });
});

describe("pickOne: a not applicable answer in other words (#2721)", () => {
  it("picks the one option that says not applicable", () => {
    expect(pickOne("Not applicable", ["N/A", "Yes", "No"])).toBe(0);
    expect(pickOne("N/A", ["Yes", "No", "Not applicable"])).toBe(2);
    expect(pickOne("Does not apply", ["N/A", "Yes", "No"])).toBe(0);
    expect(pickOne("n/a", ["Yes", "No", "Doesn't apply"])).toBe(2);
    expect(pickOne("Not Applicable.", ["N / A", "Yes"])).toBe(0);
    expect(sameOption("Not applicable", ["N/A", "Yes", "No"])).toBe("N/A");
  });
  it("picks nothing for a bare NA, a no or two matching options", () => {
    expect(pickOne("Not applicable", ["NA", "EMEA", "APAC"])).toBe(-1);
    expect(pickOne("Not applicable", ["Yes", "No", "None"])).toBe(-1);
    expect(pickOne("N/A", ["Not applicable", "Does not apply", "Yes"])).toBe(-1);
    expect(sameMeaning("No", ["N/A", "Yes"])).toBe(-1);
  });
});

describe("pickOne: a contract answer in other words (#2722)", () => {
  it("picks the one option that says contract work", () => {
    expect(pickOne("Contract", ["Full-time", "Part-time", "Contractor / Freelance"])).toBe(2);
    expect(pickOne("Contractor", ["Full-time", "Contract"])).toBe(1);
    expect(pickOne("Freelance", ["Full-time", "Contract or freelance"])).toBe(1);
    expect(pickOne("Independent contractor", ["Employee", "Contract - Freelance"])).toBe(1);
    expect(pickOne("Contract role", ["Permanent", "Contractor"])).toBe(1);
    expect(pickOne("1099", ["W-2", "Contractor"])).toBe(1);
    expect(sameOption("Contract", ["Full-time", "Contractor / Freelance"])).toBe("Contractor / Freelance");
  });
  it("picks nothing for contract-to-hire or two matching options", () => {
    expect(pickOne("Contractor", ["Full-time", "Temp-to-perm"])).toBe(-1);
    expect(pickOne("Contractor", ["Contract", "Freelance", "Full-time"])).toBe(-1);
    expect(sameMeaning("Full-time", ["Contractor", "Part-time"])).toBe(-1);
  });
});

describe("pickOne: 'Contract' is never 'Contract-to-hire' (#2726)", () => {
  it("picks Contractor / Freelance beside Contract-to-hire", () => {
    expect(pickOne("Contract", ["Full-time", "Part-time", "Contractor / Freelance", "Contract-to-hire"])).toBe(2);
    expect(pickOne("Contract", ["Full-time", "Contract-to-hire", "Contract"])).toBe(2);
  });
  it("picks nothing when only an X-to-Y option starts the answer", () => {
    expect(pickOne("Contract", ["Full-time", "Contract-to-hire", "Temp-to-perm"])).toBe(-1);
    expect(pickOne("Temp", ["Full-time", "Temp-to-perm"])).toBe(-1);
    expect(pickOptions("Contract", ["Full-time", "Contract-to-hire"])).toEqual([]);
    expect(pickOptions("Contract-to-hire", ["Full-time", "Contract"])).toEqual([]);
  });
  it("still picks the X-to-Y option itself, and other prefixes", () => {
    expect(pickOne("Contract to hire", ["Contractor / Freelance", "Contract-to-hire"])).toBe(1);
    expect(pickOne("Yes", ["Yes - I am authorized", "No - I am not"])).toBe(0);
  });
});

describe("pickOne: a contract answer is never contract-to-hire (#2726)", () => {
  it("picks contract work over a contract-to-hire option", () => {
    expect(pickOne("Contract", ["Full-time", "Part-time", "Contractor / Freelance", "Contract-to-hire"])).toBe(2);
    expect(pickOne("Contract", ["Contract-to-hire", "Freelance", "Full-time"])).toBe(1);
    expect(pickOne("Contractor", ["Contract to perm", "Contractor"])).toBe(1);
  });
  it("picks nothing when only contract-to-hire options are listed", () => {
    expect(pickOne("Contract", ["Full-time", "Contract-to-hire", "Temp-to-perm"])).toBe(-1);
    expect(pickOne("Contract", ["Full-time", "Contract to hire"])).toBe(-1);
    expect(pickOne("Contract", ["Full-time", "Temporary to Permanent"])).toBe(-1);
  });
  it("still lands a contract-to-hire answer on its own option", () => {
    expect(pickOne("Contract-to-hire", ["Contractor / Freelance", "Contract-to-hire"])).toBe(1);
    expect(pickOne("Contract to hire", ["Contract", "Contract-to-hire"])).toBe(1);
    expect(pickOne("Contract", ["Contract", "Contract-to-hire"])).toBe(0);
  });
});

describe("pickOne: a level on a numbered scale (#2731)", () => {
  const dash = ["1 - Beginner", "2 - Intermediate", "3 - Advanced", "4 - Expert"];
  it("picks the option whose words are the answer", () => {
    expect(pickOne("Expert", dash)).toBe(3);
    expect(pickOne("advanced", dash)).toBe(2);
    expect(pickOne("Advanced", ["1. Beginner", "2. Intermediate", "3. Advanced"])).toBe(2);
    expect(pickOne("Fluent", ["1: Basic", "2: Conversational", "3: Fluent", "4: Native"])).toBe(2);
    expect(pickOne("Expert", ["1) Novice", "2) Proficient", "3) Expert"])).toBe(2);
    expect(scaleOption("Intermediate", ["1 – Beginner", "2 – Intermediate"])).toBe(1);
  });
  it("goes by the number for a number answer", () => {
    expect(pickOne("4", dash)).toBe(3);
    expect(scaleOption("4", dash)).toBe(-1);
  });
  it("leaves a list alone when only some options are numbered, or the answer is no level", () => {
    expect(pickOne("Expert", ["Beginner", "2 - Intermediate", "Expert level"])).toBe(2);
    expect(scaleOption("Expert", ["Beginner", "2 - Intermediate", "4 - Expert"])).toBe(-1);
    expect(pickOne("Master", dash)).toBe(-1);
    expect(scaleOption("Expert", ["4 - Expert"])).toBe(-1);
    // A range is no scale: "0 - 2 years" is a band, read by inRange.
    expect(scaleOption("Two years", ["0 - 2 years", "3 - 5 years"])).toBe(-1);
  });
});

describe("pickOne: a numbered scale on a select with a placeholder (#2735)", () => {
  const levels = ["1 - Beginner", "2 - Intermediate", "3 - Advanced", "4 - Expert"];
  it("skips the placeholder and keeps the index in the full list", () => {
    for (const first of ["Select...", "", "Please select", "-- Select --", "Choose one", "Select an option", "Select…"]) {
      expect(pickOne("Expert", [first, ...levels]), first).toBe(4);
      expect(pickOne("Beginner", [first, ...levels]), first).toBe(1);
    }
    expect(pickOne("Advanced", ["Select...", "1. Beginner", "2. Intermediate", "3. Advanced"])).toBe(3);
    expect(pickOne("Fluent", ["Select...", "1: Basic", "2: Conversational", "3: Fluent"])).toBe(3);
    expect(pickOne("Expert", ["Select...", "1) Novice", "2) Proficient", "3) Expert"])).toBe(3);
  });
  it("still needs two numbered options, and leaves real options alone", () => {
    expect(scaleOption("Expert", ["Select...", "4 - Expert"])).toBe(-1);
    expect(scaleOption("Expert", ["Select...", "Beginner", "2 - Intermediate", "4 - Expert"])).toBe(-1);
    expect(isPlaceholder("Select...")).toBe(true);
    expect(isPlaceholder("-- Please select --")).toBe(true);
    expect(isPlaceholder("Selected candidates")).toBe(false);
    expect(isPlaceholder("Expert")).toBe(false);
  });
});

describe("pickOne: a city written another way (#2733)", () => {
  it("picks the one option naming the answer's city", () => {
    expect(pickOne("New York, NY", ["New York City", "San Francisco"])).toBe(0);
    expect(pickOne("New York", ["NYC", "SF", "LA"])).toBe(0);
    expect(pickOne("San Francisco, CA", ["NYC", "SF Bay Area"])).toBe(1);
    expect(pickOne("New York City", ["New York, NY", "Chicago, IL"])).toBe(0);
    expect(pickOne("St. Louis, MO", ["Saint Louis", "Kansas City"])).toBe(0);
    expect(pickOne("Boston, MA", ["Greater Boston Area", "Remote"])).toBe(0);
    expect(pickOne("Austin, TX", ["Austin (Hybrid)", "Dallas (Hybrid)"])).toBe(0);
  });
  it("picks nothing for two options with that city, a short answer, or another city", () => {
    expect(cityOption("New York, NY", ["New York City", "NYC"])).toBe(-1);
    expect(cityOption("Portland", ["Portland, OR", "Portland, ME"])).toBe(-1);
    expect(cityOption("LA", ["Los Angeles", "Louisiana"])).toBe(-1);
    expect(pickOne("Bay Area", ["SF Bay Area", "New York"])).toBe(-1);
    expect(cityOption("Bay Area", ["San Francisco", "New York"])).toBe(-1);
    expect(pickOne("Newark, NJ", ["New York City", "Boston"])).toBe(-1);
    // Only a state or country after the comma: these are no cities.
    expect(pickOne("Yes, but not now", ["Yes, immediately", "No"])).toBe(-1);
    expect(cityOption("London, England, United Kingdom", ["London", "Paris"])).toBe(-1);
  });
});

describe("pickOne: 'LA' is Los Angeles on an option (#2760)", () => {
  it("picks LA for a Los Angeles answer", () => {
    expect(pickOne("Los Angeles", ["SF", "LA", "NYC"])).toBe(1);
    expect(pickOne("Los Angeles, CA", ["LA", "NYC"])).toBe(0);
    expect(pickOne("Los Angeles", ["Greater LA Area", "SF Bay Area"])).toBe(0);
    expect(pickOne("Los Angeles", ["LA Metro", "Remote"])).toBe(0);
  });
  it("leaves LA as Louisiana on a state list, and an answer of LA no city", () => {
    expect(cityOption("Los Angeles, CA", ["NY", "LA", "TX"])).toBe(-1);
    expect(cityOption("LA", ["Los Angeles", "Louisiana"])).toBe(-1);
    expect(pickOne("Louisiana", ["LA", "TX"])).toBe(0);
  });
});

describe("pickOne and pickOptions: accents don't count (#2737)", () => {
  it("picks the accented option for a plain answer, and the reverse", () => {
    expect(pickOne("Sao Paulo", ["Rio de Janeiro, Brazil", "São Paulo, Brazil"])).toBe(1);
    expect(pickOne("Montreal", ["Toronto, ON", "Montréal, QC"])).toBe(1);
    expect(pickOne("Zurich", ["Zürich", "Geneva"])).toBe(0);
    expect(pickOne("Bogota", ["Bogotá", "Medellín"])).toBe(0);
    expect(pickOne("Cote d'Ivoire", ["Côte d’Ivoire", "Ghana"])).toBe(0);
    expect(pickOne("Curacao", ["Aruba", "Curaçao"])).toBe(1);
    expect(pickOne("Montréal", ["Montreal", "Toronto"])).toBe(0);
    expect(pickOne("Medellín, Colombia", ["Bogota", "Medellin"])).toBe(1);
    expect(pickOptions("Malmo\nSao Paulo", ["Malmö", "São Paulo", "Oslo"])).toEqual(["Malmö", "São Paulo"]);
    expect(sameOption("Quebec City", ["Québec City", "Ottawa"])).toBe("Québec City");
  });
  it("still tells different words apart and keeps other scripts", () => {
    expect(pickOne("Sao Paulo", ["Rio de Janeiro", "Salvador"])).toBe(-1);
    expect(pickOne("नमस्ते", ["नमस्ते", "नमस"])).toBe(0);
    expect(pickOne("Sí", ["Sí", "No"])).toBe(0);
    expect(pickOne("No", ["Sí", "No"])).toBe(1);
  });
});

describe("pickOne and pickOptions: '&' is 'and' (#2739)", () => {
  it("picks the option written with the other one", () => {
    expect(pickOne("Research and Development", ["Research & Development", "Sales & Marketing"])).toBe(0);
    expect(pickOne("Research & Development", ["Sales and Marketing", "Research and Development"])).toBe(1);
    expect(pickOne("Design & Research", ["Design and Research", "Engineering"])).toBe(0);
    expect(pickOne("Media and Entertainment", ["Arts&Design", "Media&Entertainment"])).toBe(1);
    expect(pickOptions("Research and Development\nSales and Marketing", ["Research & Development", "Sales & Marketing", "Legal"])).toEqual(["Research & Development", "Sales & Marketing"]);
    expect(sameOption("Sales and Marketing", ["Sales & Marketing"])).toBe("Sales & Marketing");
  });
  it("still needs the whole option", () => {
    expect(pickOne("Research & Design", ["Research and Development", "Design"])).toBe(-1);
  });
});

describe("pickOne: a country option led by a flag or dial code (#2741)", () => {
  it("picks the country", () => {
    expect(pickOne("United States", ["🇨🇦 Canada (+1)", "🇺🇸 United States (+1)"])).toBe(1);
    expect(pickOne("Ireland", ["🇬🇧 United Kingdom", "🇮🇪 Ireland"])).toBe(1);
    expect(pickOne("United States", ["+44 United Kingdom", "+1 United States"])).toBe(1);
    expect(pickOne("USA", ["(+1) United States", "(+44) United Kingdom"])).toBe(0);
    expect(pickOne("UK", ["🇺🇸 United States", "🇬🇧 United Kingdom"])).toBe(1);
    expect(placeOf("🇺🇸 United States (+1)")).toBe("united states");
    expect(placeOf("+1 United States")).toBe("united states");
  });
  it("still tells countries apart and leaves numbers alone", () => {
    expect(pickOne("Ireland", ["🇬🇧 United Kingdom", "🇺🇸 United States"])).toBe(-1);
    expect(pickOne("United States", ["+1 United States Minor Outlying Islands", "+44 United Kingdom"])).toBe(-1);
    expect(placeOf("+1")).toBeNull();
    expect(pickOne("5 years", ["3-5 years", "6+ years"])).toBe(0);
  });
});

describe("pickOne: intern, temp and perm short or long (#2745)", () => {
  it("picks the option written the other way", () => {
    expect(pickOne("Internship", ["Intern", "Full-time"])).toBe(0);
    expect(pickOne("Intern", ["Full-time", "Internship"])).toBe(1);
    expect(pickOne("Temporary", ["Temp", "Permanent"])).toBe(0);
    expect(pickOne("Temp", ["Permanent", "Temporary"])).toBe(1);
    expect(pickOne("Permanent", ["Temp", "Perm"])).toBe(1);
    expect(pickOne("Perm", ["Temporary", "Permanent position"])).toBe(1);
    expect(sameOption("Internship", ["Intern", "Full-time"])).toBe("Intern");
  });
  it("leaves other answers alone", () => {
    expect(pickOne("Temp", ["Temp-to-perm", "Full-time"])).not.toBe(0);
    expect(pickOne("Temporary", ["Temp", "Temp work", "Full-time"])).toBe(-1);
    expect(sameMeaning("Full-time", ["Permanent", "Temp"])).toBe(-1);
  });
});

describe("pickOne: a green card and permanent residence in any of their words (#2843)", () => {
  it("picks the option written the other way", () => {
    expect(pickOne("Green card holder", ["U.S. Citizen", "U.S. Permanent Resident", "H-1B"])).toBe(1);
    expect(pickOne("Permanent resident", ["US Citizen", "Green Card", "Other"])).toBe(1);
    expect(pickOne("I am a green card holder", ["Citizen", "Lawful Permanent Resident", "Visa holder"])).toBe(1);
    expect(pickOne("LPR", ["U.S. citizen", "Green card holder"])).toBe(1);
    expect(pickOne("Green card", ["Permanent Resident (LPR)", "Temporary visa"])).toBe(0);
    expect(sameOption("Green card holder", ["U.S. Citizen", "U.S. Permanent Resident"])).toBe("U.S. Permanent Resident");
  });
  it("leaves other answers alone", () => {
    expect(sameMeaning("Green card holder", ["U.S. Citizen or Permanent Resident", "Other"])).toBe(-1);
    expect(sameMeaning("Permanent", ["Permanent resident", "Temp"])).toBe(-1);
    expect(sameMeaning("Green card", ["Not a permanent resident", "US citizen"])).toBe(-1);
    expect(sameMeaning("US citizen", ["Green card holder", "H-1B"])).toBe(-1);
    expect(sameMeaning("Green card", ["Permanent resident", "Green card holder"])).toBe(-1);
  });
});

describe("pickOne: a month written long or short (#2845)", () => {
  const short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const long = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  it("picks the option written the other way", () => {
    expect(pickOne("January", short)).toBe(0);
    expect(pickOne("Sept", long)).toBe(8);
    expect(pickOne("Sept.", short)).toBe(8);
    expect(pickOne("dec", ["Select month", ...long])).toBe(12);
    expect(pickOne("March", ["Month", ...short])).toBe(3);
    expect(sameOption("October", short)).toBe("Oct");
  });
  it("leaves other answers alone", () => {
    expect(sameMeaning("March 2024", short)).toBe(-1);
    expect(sameMeaning("Jan", ["Jan", "January"])).toBe(-1);
    expect(sameMeaning("Marketing", short)).toBe(-1);
    expect(pickOne("May", long)).toBe(4);
  });
});

describe("pickOne: a shift by its order, as a word or a number (#3075)", () => {
  const shifts = ["1st shift", "2nd shift", "3rd shift"];
  it("picks the option written the other way", () => {
    expect(pickOne("Second shift", shifts)).toBe(1);
    expect(pickOne("Third shift", shifts)).toBe(2);
    expect(pickOne("First", shifts)).toBe(0);
    expect(pickOne("2nd", ["First Shift", "Second Shift", "Third Shift"])).toBe(1);
    expect(pickOne("Second shift", ["Shift 1", "Shift 2", "Shift 3"])).toBe(1);
    expect(pickOne("third shift", ["1st Shift (7am - 3pm)", "2nd Shift (3pm - 11pm)", "3rd Shift (11pm - 7am)"])).toBe(2);
    expect(pickRadio("Second shift", shifts)).toEqual(["2nd shift"]);
  });
  it("leaves other answers alone", () => {
    expect(sameMeaning("Second shift", ["Day", "Night"])).toBe(-1);
    expect(sameMeaning("Second shift", ["2nd shift", "Second shift (3pm - 11pm)"])).toBe(-1);
    expect(sameMeaning("Swing shift", shifts)).toBe(-1);
    expect(sameMeaning("Second", ["2nd choice", "3rd choice"])).toBe(-1);
    expect(pickOne("Any", [...shifts, "Any"])).toBe(3);
  });
});

describe("pickOne: a title word short or long (#2744)", () => {
  it("picks the option written the other way", () => {
    expect(pickOne("VP", ["Manager", "Director", "Vice President", "C-level"])).toBe(2);
    expect(pickOne("Vice President", ["Director", "VP"])).toBe(1);
    expect(pickOne("Sr. Director", ["Director", "Senior Director", "VP"])).toBe(1);
    expect(pickOne("Senior", ["Junior", "Mid", "Sr.", "Lead"])).toBe(2);
    expect(pickOne("Senior Vice President", ["VP", "SVP", "EVP"])).toBe(1);
    expect(pickOne("Jr", ["Junior", "Senior"])).toBe(0);
    expect(sameOption("VP", ["Director", "Vice President"])).toBe("Vice President");
  });
  it("still needs the whole option", () => {
    expect(pickOne("Vice President", ["SVP", "EVP"])).toBe(-1);
    expect(pickOne("Senior", ["Senior Vice President", "Junior"])).not.toBe(1);
  });
});

describe("pickOne: a bare number does not start a decimal or thousands option (#2879)", () => {
  it("picks the band the number is in", () => {
    expect(pickOne("2", ["Less than 1 year", "1-2 years", "2.5+ years"])).toBe(1);
    expect(pickOne("$50", ["$40 - $60 per hour", "$50,000 - $75,000"])).toBe(0);
  });
  it("still starts an option that goes on with a word or a space", () => {
    expect(pickOne("2", ["1", "2 years", "3+ years"])).toBe(1);
    expect(pickOne("5", ["Less than 5", "5+", "10+"])).toBe(1);
  });
});

describe("pickOne: a Yes or No option beats a bare Accept or Decline (#2881)", () => {
  it("picks the option that starts with the answer", () => {
    expect(pickOne("No", ["Yes, I will require sponsorship", "No, I will not require sponsorship", "Decline"])).toBe(1);
    expect(pickOne("Yes", ["Yes, I am willing to relocate", "No", "Accept"])).toBe(0);
  });
  it("still reads Decline, Accept, Y and N when no option starts with the answer", () => {
    expect(pickOne("No", ["Accept", "Decline"])).toBe(1);
    expect(pickOne("Yes", ["I agree", "I disagree"])).toBe(0);
    expect(pickOne("No", ["Y", "N"])).toBe(1);
    expect(pickOne("No", ["None of the above", "N"])).toBe(1);
  });
});

describe("a doctorate in words picks its level (#2987)", () => {
  const list = ["High School", "Bachelor's Degree", "Master's Degree", "Doctorate"];
  it.each(["Doctor of Philosophy", "Doctor of Philosophy in HCI", "Doctor of Education", "Doctor of Psychology", "Doctor of Business Administration", "Doctor of Nursing Practice"])("%s is Doctorate", (a) => {
    expect(degreeOption(a, list)).toBe(3);
  });
  it("PhD picks a Doctor of Philosophy option", () => {
    expect(degreeOption("PhD", ["Bachelor's Degree", "Master's Degree", "Doctor of Philosophy"])).toBe(2);
    expect(degreeOf("Doctor of Philosophy (PhD)")).toBe("doctorate");
  });
  it.each(["Doctor of Medicine", "Juris Doctor", "Doctor of Philosophy candidate"])("%s picks nothing", (a) => {
    expect(degreeOption(a, list)).toBe(-1);
  });
});

describe("pickOne: no travel in other words (#3082)", () => {
  const none = ["None", "Up to 25%", "Up to 50%", "Over 50%"];
  const zero = ["0%", "1-25%", "26-50%", "51-75%", "76-100%"];
  it.each(["0%", "0 %", "No travel", "Not willing to travel", "Zero", "None", "I cannot travel"])("picks None for %s", (a) => expect(none[pickOne(a, none)]).toBe("None"));
  it.each(["None", "No travel", "Not willing to travel", "0 percent", "Zero", "No travel required"])("picks 0%% for %s", (a) => expect(zero[pickOne(a, zero)]).toBe("0%"));
  it("picks 'None (0%)' for 0%", () => expect(pickOne("0%", ["None (0%)", "Up to 25%"])).toBe(0));
  it("keeps a travel share on its range", () => {
    expect(none[pickOne("25%", none)]).toBe("Up to 25%");
    expect(zero[pickOne("20%", zero)]).toBe("1-25%");
  });
  it("leaves two zero options alone", () => expect(pickOne("No travel", ["None", "0%", "Up to 25%"])).toBe(-1));
});
