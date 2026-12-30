import { describe, expect, it } from "vitest";
import { boardSaysClosed, classifyPage, closedNote, ownNotes, repostedNote, sentToBoardHome } from "./linkState";

describe("ownNotes (#792)", () => {
  it("drops Refd's closed line and keeps what the person wrote", () => {
    const line = closedNote("page answered 404", "2026-11-01");
    expect(ownNotes(line)).toBe("");
    expect(ownNotes(`Ask Sam (recruiter) about this.\n\n${line}`)).toBe("Ask Sam (recruiter) about this.");
    expect(ownNotes(`${line}\n\nReopened, applying anyway.`)).toBe("Reopened, applying anyway.");
    expect(ownNotes("Closed: the role went to an internal hire.")).toBe("Closed: the role went to an internal hire.");
  });

  it("drops a closed line saved under the old name, Lookout (#30)", () => {
    const old = "Closed: the posting was gone (page answered 404) as of 2026-11-01. Lookout archived it.";
    expect(closedNote("page answered 404", "2026-11-01")).not.toBe(old);
    expect(ownNotes(`Ask Sam about this.\n\n${old}`)).toBe("Ask Sam about this.");
  });

  it("drops Refd's reposted line too (#1362)", () => {
    const closed = closedNote("page answered 404", "2026-11-01");
    const reposted = repostedNote("2026-11-19", "https://jobs.example.com/acme/456");
    expect(ownNotes(`${closed}\n\n${reposted}`)).toBe("");
    expect(ownNotes(`Ask Sam about this.\n\n${closed}\n\n${reposted}`)).toBe("Ask Sam about this.");
    expect(ownNotes("Reposted on LinkedIn, maybe apply there.")).toBe("Reposted on LinkedIn, maybe apply there.");
  });
});

describe("classifyPage", () => {
  it("treats 404 and 410 as gone", () => {
    expect(classifyPage(404, "").state).toBe("gone");
    expect(classifyPage(410, "").state).toBe("gone");
  });
  it("treats Workable's ?not_found=true redirect as gone (#1099)", () => {
    expect(classifyPage(200, "Workable", "https://apply.workable.com/acme/?not_found=true")).toEqual({ state: "gone", reason: "the job board says it's closed" });
    expect(classifyPage(200, "Workable", "https://apply.workable.com/acme/j/ABC123/").state).toBe("open");
  });

  // job-boards.greenhouse.io/airbnb/jobs/1 -> /airbnb?error=true -> careers.airbnb.com/positions/ (#1925).
  it("treats a ?error=true hop on the way to a company careers page as gone (#1925)", () => {
    const via = ["https://job-boards.greenhouse.io/airbnb?error=true", "https://careers.airbnb.com/positions/"];
    expect(classifyPage(200, "Open positions. Engineering, Design, Product", "https://careers.airbnb.com/positions/", via)).toEqual({ state: "gone", reason: "the job board says it's closed" });
    expect(classifyPage(200, "Open positions. Engineering, Design, Product", "https://careers.airbnb.com/positions/", ["https://careers.airbnb.com/positions/"]).state).toBe("open");
  });

  // jobs.jobvite.com/nutanix/job/<id> -> /careers/nutanix/jobs?error=404 (#1927).
  it.each(["https://jobs.jobvite.com/careers/nutanix/jobs?error=404", "https://jobs.jobvite.com/careers/acme/jobs?c=Design&error=410"])("treats Jobvite's ?error=404 redirect as gone: %s (#1927)", (u) => {
    expect(classifyPage(200, "Open jobs at Nutanix. Engineering, Design", u)).toEqual({ state: "gone", reason: "the job board says it's closed" });
  });

  it.each(["https://jobs.example.com/careers?error=4040", "https://jobs.example.com/careers?error=404x", "https://jobs.example.com/careers?error=500", "https://jobs.example.com/careers?myerror=404"])("leaves other error values alone: %s (#1927)", (u) => {
    expect(classifyPage(200, "Product Designer. Apply now.", u).state).toBe("open");
  });

  it("treats Greenhouse's ?error=true redirect as gone", () => {
    expect(classifyPage(200, "Open roles at Acme", "https://job-boards.greenhouse.io/acme?error=true").state).toBe("gone");
  });
  it("reads closed wording on a live page", () => {
    expect(classifyPage(200, "TITLE: Designer\nThis job is no longer accepting applications").state).toBe("gone");
    expect(classifyPage(200, "Sorry, the position has been filled.").state).toBe("gone");
    expect(classifyPage(200, "Job not found").state).toBe("gone");
  });
  it.each([
    "Previous posting expired, this is a new posting for the same role.",
    "The original listing was removed by mistake; this is the live listing.",
    "Our last opening closed fast, so apply soon. This role is open now.",
    "Note: the prior job posting has been closed and replaced by this one.",
    "Our earlier design role was filled in June. We're growing and hiring again.",
  ])("leaves a note about an earlier posting open: %j (#2154)", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
  it.each(["This job is no longer available.", "Sorry, this posting has expired.", "Old link? This job has been closed."])("still reads %j as gone (#2154)", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });
  it.each([
    "The position was filled internally last year, and has now reopened.",
    "This role was closed in 2023 and is now open again.",
    "This position was filled in May but has re-opened.",
    "The job was removed by mistake and is back open.",
  ])("leaves a job that reopened open: %j (#2251)", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
  it.each([
    "This position has been filled.",
    "This job has been closed and will not be reopened.",
    "This role was filled; it won't reopen.",
    "This position has been filled. Similar roles reopen often, so check back.",
  ])("still reads %j as gone (#2251)", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });
  it("reads closed wording with curly apostrophes (#734)", () => {
    expect(classifyPage(200, "The position you’re looking for could not be found.").state).toBe("gone");
    expect(classifyPage(200, "Sorry, the job you’re looking for can’t be found").state).toBe("gone");
    expect(classifyPage(200, "The job you're looking for can't be found").state).toBe("gone");
  });
  it.each([
    "This job is closed",
    "Oops! The job you are looking for has been filled or removed.",
    "The position you’re trying to apply for has been closed",
    "Sorry, this position is not available anymore.",
    "This job ad has expired",
    "Job expired",
    "The page you are looking for doesn't exist.",
    "Sorry, but we can’t find that page.",
  ])("reads %s as closed (#747)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each([
    "TITLE: Product Designer\nApplications close December 1. This role is closely tied to our growth team.",
    "TITLE: Design Lead\nYou will own the closed beta and the expired-session flows.",
    "TITLE: UX Engineer\nThis position is not available to contractors.",
  ])("keeps %s open (#747)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each([
    "This job posting has closed.",
    "Applications have closed for this role.",
    "The posting has closed",
    "This vacancy has now closed",
    "Sorry, this opportunity is closed.",
    "Job Closed",
    "This requisition is no longer accepting candidates",
    "We are not accepting applications for this position at this time",
    "The job posting you're looking for might have closed or it has been removed",
  ])("reads %s as closed (#760)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each(["This job opening is closed.", "This job opening has closed.", "This requisition is closed.", "This job posting is expired.", "This job opening has expired."])(
    "reads %s as closed (#1361)",
    (text) => {
      expect(classifyPage(200, text).state).toBe("gone");
    },
  );
  it.each([
    "TITLE: Designer\nThis job opening is closed to agencies. Apply directly.",
    "TITLE: Designer\nRequisition closed date: 12/31. Apply now.",
    "TITLE: Designer\nJob opening expired-date: 2026-12-31",
  ])("keeps %s open (#1361)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each([
    "TITLE: Engineer\nThis role is closed to agencies. Apply directly.",
    "TITLE: Designer\nWe are not accepting applications from candidates who need sponsorship.",
    "TITLE: PM\nYou will lead the closed beta. Applications close Friday.",
  ])("keeps %s open (#760)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each(["Applications for this role are closed to agencies. Apply now.", "Applications are closed to third-party recruiters."])("keeps %s open (#1103)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each(["Applications are closed.", "Applications for this position have now closed. Thank you."])("still reads %s as closed (#1103)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each([
    "Applications for this vacancy are now closed.",
    "Applications for this posting have closed.",
    "Applications for this opportunity are closed.",
    "Applications are no longer being accepted for this position.",
    "Applications are no longer being considered.",
  ])("reads %s as closed (#1158)", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "Applications for this vacancy are closed to agencies. Apply now.",
    "Applications are no longer being accepted from third-party agencies. Apply now.",
    "Applications are no longer being accepted via email. Please apply through this page.",
    "Applications are no longer being accepted by email; use the form below.",
  ])("keeps %s open (#1158)", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it.each(["Applications for this position are no longer being accepted.", "Applications for this role are no longer being considered."])(
    "reads %s as closed (#1732)",
    (text) => {
      expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
    },
  );
  it("keeps 'Applications for this position are no longer being accepted from agencies' open (#1732)", () => {
    expect(classifyPage(200, "TITLE: Product Designer\nTEXT: Applications for this position are no longer being accepted from agencies. Apply now.").state).toBe("open");
  });
  it.each([
    "TITLE: Senior Designer\nPosition Closed Date 11/30/2026. Apply now.",
    "TITLE: Director of UX\nOpportunity Closed Date: 12/31/2026",
    "TITLE: Design Lead\nJob Posting Closed-Date: December 15, 2026",
    "TITLE: Product Designer\nThis role is closed-loop: you own research through launch.",
  ])("keeps %s open (#832)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each([
    "TITLE: Designer\nWe are not accepting applications at this time from third-party recruiters.",
    "TITLE: Designer\nWe are not accepting applications for this role from candidates who require sponsorship.",
    "TITLE: Senior Designer\nJob Posting Expired Date: 12/31/2026\nApply now",
    "TITLE: Design Lead\nPosting Expired-Date: December 15, 2026",
  ])("keeps %s open (#1083)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each(["We are not accepting applications at this time.", "This job has expired.", "Job posting expired"])("still reads %s as closed (#1083)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each(["This job has closed. Closed date: 2026-11-01", "Job Closed - see our other openings", "This position is closed."])("still reads %s as closed (#832)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each([
    "Review of applications begins November 1 and continues until the position has been filled.",
    "This posting will remain open until the position has been filled.",
    "Once the position has been filled, this posting will be removed.",
    "Applications are accepted until this position has been filled.",
    "This role is no longer open to candidates requiring sponsorship.",
  ])("keeps %s open (#903)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each([
    "Applications will be accepted till the position has been filled.",
    "This posting stays open 'til the role has been filled.",
    "We review applications on a rolling basis til this position is filled.",
    "Open ’til this job has been filled.",
  ])("keeps %s open: till and 'til read like until (#1101)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each([
    "Our San Francisco office is no longer open; this role is fully remote.",
    "The Austin store is no longer open, so this team works from Dallas.",
  ])("keeps %s open: something else is no longer open, not the job (#1298)", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
  it.each(["The job you are looking for is no longer open.", "No longer open", "Sorry, this posting is no longer open. See other roles."])("still reads %s as closed (#1298)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each(["Sorry, the position has been filled.", "This position has been filled. Thank you for your interest.", "This job is no longer open."])("still reads %s as closed (#903)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
  it.each([
    "TITLE: Senior Product Designer, Design Systems\nTEXT: You will own the creation and maintenance of our design system. Apply now.",
    "TITLE: Facilities Maintenance Manager\nTEXT: Keep our offices running. Apply now.",
  ])("reads a live posting that mentions maintenance as open (#933): %s", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });

  it.each([
    "TITLE: Designer\nTEXT: Visa sponsorship is no longer available for this role. Apply now",
    "TITLE: Designer\nTEXT: We are no longer accepting candidates from third-party agencies. Apply now",
    "TITLE: Designer\nTEXT: Our old office is no longer active; we are fully remote. Apply now",
    // #1027: the channel changed, not the job.
    "TITLE: Designer\nTEXT: We are no longer accepting applications via email. Please apply through this page.",
    "TITLE: Designer\nTEXT: We are no longer accepting applications by email; use the form below.",
    "TITLE: Designer\nTEXT: We are no longer accepting applications through LinkedIn. Apply here instead.",
  ])("keeps a live posting whose side note says no longer (#933): %s", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });

  it.each([
    "This listing is no longer available.",
    "Sorry, this job may be no longer available.",
    "TITLE: Designer\nNo longer available",
    "Oops! No longer posted.",
    "We are no longer accepting candidates for this role.",
    "We are no longer accepting applications.",
    "This role is no longer accepting applications through this portal.",
  ])("still reads %s as closed (#933)", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });

  it.each(["Scheduled maintenance in progress. Back soon.", "This site is under maintenance.", "Careers is offline due to planned maintenance."])(
    "still reads a maintenance page as unknown (#933): %s",
    (text) => {
      expect(classifyPage(200, text).state).toBe("unknown");
    },
  );

  it("closed wording beats a stray maintenance mention", () => {
    expect(classifyPage(200, "We're sorry, but it looks like this job may be no longer available or does not exist. Site maintenance notice").state).toBe("gone");
  });
  it("never closes on maintenance, blocks or server errors", () => {
    expect(classifyPage(200, "jobs.example.com site is currently down for maintenance.").state).toBe("unknown");
    expect(classifyPage(503, "").state).toBe("unknown");
    expect(classifyPage(403, "").state).toBe("unknown");
    expect(classifyPage(200, "Please verify you are human").state).toBe("unknown");
  });
  it("keeps a normal posting open", () => {
    expect(classifyPage(200, "TITLE: Director, Product Design\nAbout the role: lead a team of 8...").state).toBe("open");
  });
});

describe("\"filled\" wording (#957)", () => {
  it.each([
    "Applications will be accepted until such time as the position has been filled.",
    "This posting will remain open until such time as the role has been filled.",
  ])("keeps a live posting open: %s", (text) => {
    expect(classifyPage(200, `TITLE: Program Manager\nTEXT:\n${text}`).state).toBe("open");
  });
  it.each(["Sorry, this position has already been filled.", "This role has already been filled.", "Unfortunately, the position has now been filled."])(
    "reads a filled posting as gone: %s",
    (text) => {
      expect(classifyPage(200, `TITLE: Program Manager\nTEXT:\n${text}`).state).toBe("gone");
    },
  );
});


describe("how long a job has been open is not closed wording (#1935)", () => {
  it("keeps 'has been available' and 'no longer filled by' open", () => {
    expect(classifyPage(200, "Senior Product Designer\nNew York, NY\nThis position has been available since October 1. Apply today.").state).toBe("open");
    expect(classifyPage(200, "Designer\nThis role has been available for 30 days. We review applications weekly.").state).toBe("open");
    expect(classifyPage(200, "Designer\nThis position is no longer filled by a contractor; it is now a full-time role.").state).toBe("open");
  });

  it("still reads 'no longer available' and 'has been filled' as closed", () => {
    expect(classifyPage(200, "Designer\nThis position is no longer available.").state).toBe("gone");
    expect(classifyPage(200, "Designer\nThis position has been filled.").state).toBe("gone");
  });
});

describe("live wording that reads like closed, and closed wording that was missed (#980)", () => {
  it.each([
    "Applications will be accepted until such time as this position has been filled.",
    "This posting will be taken down as soon as the position has been filled.",
    "Applications are reviewed on a rolling basis until the job opening has been filled.",
    "We will accept applications until this role has been filled.",
    "Visa sponsorship for this position is no longer available.",
    "Relocation support for this role is no longer available.",
  ])("keeps a live posting open: %s", (text) => {
    expect(classifyPage(200, `TITLE: Senior Product Designer\nTEXT:\n${text}`).state).toBe("open");
  });
  it.each([
    "This position is no longer accepting applicants.",
    "This vacancy has expired.",
    "This opportunity has expired.",
    "Sorry, this job is no longer available.",
    "Thanks for applying! Once again, this position has been filled.",
  ])("reads a closed posting as gone: %s", (text) => {
    expect(classifyPage(200, `TITLE: Senior Product Designer\nTEXT:\n${text}`).state).toBe("gone");
  });
});

describe("a condition word only counts when it leads into the closed phrase (#1006)", () => {
  it.each([
    "Thank you for your interest. After careful consideration, this position has been filled.",
    "Unfortunately, after a great response, this job is no longer available.",
    "Due to a high volume of applications received before the deadline, applications are now closed.",
    "When we posted this role we got a big response; this posting has expired.",
  ])("reads a closed posting as gone: %s", (text) => {
    expect(classifyPage(200, `TITLE: Senior Product Designer\nTEXT:\n${text}`).state).toBe("gone");
  });

  it("reads the line before \"No longer available\" as its own line", () => {
    expect(classifyPage(200, "TITLE: After School Program Coordinator\nTEXT:\nAfter School Program Coordinator\nNo longer available").state).toBe("gone");
  });

  it.each([
    "Once the role is filled, the posting is closed.",
    "If the position has been filled, this page will say so.",
    "Applications are reviewed after the deadline until the position has been filled.",
    "We review applications weekly; after the role has been filled the posting is removed.",
  ])("keeps a live posting open: %s", (text) => {
    expect(classifyPage(200, `TITLE: Senior Product Designer\nTEXT:\n${text}`).state).toBe("open");
  });
});

describe("a perk that is no longer available is not the job (#1007)", () => {
  const live = (line: string) => `TITLE: Senior Product Designer\nTEXT:\nSenior Product Designer\nNew York, NY (Hybrid)\nAbout the role: lead design for our payments app.\n${line}\nResponsibilities: ship work. Apply now.`;
  it.each([
    "Visa sponsorship: No longer available for this role.",
    "Relocation assistance: no longer available.",
    "Please note: the opportunity to work fully remote is no longer available; this role is hybrid.",
  ])("keeps a live posting open: %s", (line) => {
    expect(classifyPage(200, live(line)).state).toBe("open");
  });
  it.each(["TITLE: Designer\nTEXT: No longer available", "Status: No longer available", "Job: no longer posted", "This opportunity is no longer available."])(
    "still reads a closed page as gone: %s",
    (text) => {
      expect(classifyPage(200, text).state).toBe("gone");
    },
  );
});

describe("more closed wordings (#1251)", () => {
  it.each([
    "This vacancy has been filled.",
    "This opportunity has been filled.",
    "This listing has been removed.",
    "This listing has been filled.",
    "This job ad has been removed.",
    "The job you are trying to apply for is no longer available.",
    "The position you are attempting to view is no longer available.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "We will accept applications until the vacancy has been filled. Apply now.",
    "Once this opportunity has been filled, the listing will come down. Apply now.",
    "The opportunity to work from anywhere is no longer available. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  // Past tense and "requested" (#2309).
  it.each([
    "The position you tried to view has been removed.",
    "The job you tried to access is no longer available.",
    "The role you attempted to apply for has been filled.",
    "The job posting you requested has been taken down.",
    "The page you requested has been removed.",
  ])("reads %s as closed (#2309)", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "If the job you tried to view has been filled, we will tell you by email. Apply now.",
    "Send us the role you requested and we will review it. Apply now.",
  ])("keeps %s open (#2309)", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("a job that was removed (#1271)", () => {
  it.each([
    "Sorry, this job was removed at 3:14 a.m. (CST) on Friday, November 7, 2026.",
    "This position was filled.",
    "This posting was closed by the employer.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "This role was created to lead our design system. Apply now.",
    "This position was available to remote candidates last year; it is now hybrid. Apply now.",
    "The person in this role was filled in on our roadmap. Apply now.",
    "We will review applications until the position was filled. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("a job post or advert that expired, closed or was archived (#1279)", () => {
  it.each([
    "This job post has expired.",
    "This job post is closed.",
    "This advert has expired.",
    "This job advert has now closed.",
    "This job has been archived.",
    "Sorry, this posting was archived by the employer.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "Job Post Expired Date: 12/31/2026. Apply now.",
    "This job post is closed to agencies. Apply now.",
    "We archived our old design system and this role will build the new one. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("an advert that was withdrawn or removed (#2474)", () => {
  it.each([
    "This advert has been withdrawn.",
    "This advert has been removed by the employer.",
    "This advertisement has been withdrawn.",
    "Sorry, this advert was removed.",
    "This job advert has now been withdrawn.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "After our TV advert was removed from air, you'll plan the relaunch. Apply now.",
    "You'll check this advert has been removed from every channel once the campaign ends. Apply now.",
    "Once this advert has been withdrawn, we will contact shortlisted candidates. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Marketing Manager\nTEXT: ${text}`).state).toBe("open");
  });
});

describe("Seek's no longer advertised and USAJOBS' announcement has closed (#2550)", () => {
  it.each([
    "This job is no longer advertised.\nJobs remain on SEEK for 30 days, unless removed by the advertiser.",
    "This job announcement has closed\nSearch for similar jobs",
    "This vacancy announcement is closed.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Visual Information Specialist\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "This announcement closes on 12/31/2026. Apply now.",
    "The pay for this role is no longer advertised as a band; ask us. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Visual Information Specialist\nTEXT: ${text}`).state).toBe("open");
  });
});

describe("stock closed-job pages (#1427)", () => {
  it.each([
    "This job no longer exists.",
    "Sorry, the job listing you are looking for no longer exists.",
    "The job you are looking for does not exist.",
    "This job does not exist anymore.",
    "Sorry, this job is not available.",
    "The job you are looking for is not available.",
    "This position is not currently accepting applications",
    "Applications closed",
    "The application deadline has passed.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "This is a role that doesn't exist yet: you will define it.",
    "This position does not exist at most companies. Apply now.",
    "This role is not available for visa sponsorship. Apply now.",
    "We are not currently accepting applications from agencies. Apply now.",
    "Applications closed on a rolling basis are reviewed weekly. Apply now.",
    "Apply before the deadline. Once the application deadline has passed, we review every submission.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("a deadline that has passed (#1714)", () => {
  it.each([
    "The deadline to apply for this job has passed.",
    "The deadline for this position has passed.",
    "The application deadline for this role has now passed.",
    "Sorry, the deadline for applications has already passed.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "The deadline to apply for this job is December 15. Apply now.",
    "If the deadline for this position has passed, we will still review your application.",
    "Make sure you apply before the deadline for this role. Once the deadline to apply has passed, we review every submission.",
    "You will manage projects and track when the deadline for each deliverable has passed.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("applications closed on a date (#2476)", () => {
  it.each([
    "Applications closed on 5 December 2026.",
    "Applications closed on Friday, 5th December 2026.",
    "Applications closed on Dec 5, 2026.",
    "Applications closed as of 2026-12-05.",
    "Application closed on 05/12/2026",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "Applications close on 31 December 2026. Apply now.",
    "Applications closed on a rolling basis are reviewed weekly. Apply now.",
    "If applications closed on 5 December, we will repost the role. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
});

describe("apply-to and soft 404 wordings (#1441)", () => {
  it.each([
    "The job you're trying to apply to has been closed.",
    "The position you are attempting to apply to is no longer available.",
    "The page you requested could not be found.",
    "Sorry, the page you have requested cannot be found on our server.",
    "This page can't be found.",
    "The job could not be found.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "Apply soon. Until the job you're trying to apply to has been filled, we review every week.",
    "The right person for this job cannot be found on other boards, so we post here. Apply now.",
    "We built a page that cannot be found anywhere else: our design system docs. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("no longer live, deleted, withdrawn and cancelled (#1451)", () => {
  it.each([
    "This job is no longer live.",
    "Sorry, this job is no longer live",
    "This job has been deleted.",
    "This job listing has been deleted",
    "This job has been taken down",
    "The job ad has been withdrawn",
    "This job has been unpublished",
    "This position has been cancelled.",
    "This requisition was canceled.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "Apply now. Once this position has been cancelled or filled, we take the posting down.",
    "The visa requirement for this role has been withdrawn. Apply now.",
    "The travel for this role has been taken down to two days a month. Apply now.",
    "Our old app is no longer live; you will build its replacement. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("no longer hiring and stopped accepting applications (#1458)", () => {
  it.each([
    "We're no longer hiring for this role.",
    "We’re no longer hiring for this position",
    "We are no longer recruiting for this position.",
    "We have stopped accepting applications for this job.",
    "The company has stopped accepting applications.",
    "We've stopped accepting candidates for this opening.",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "We are no longer recruiting through agencies. Apply now.",
    "We have stopped accepting applications from third-party recruiters. Apply below.",
    "We have stopped accepting applications by email; apply on this page.",
    "Once we have stopped accepting applications for this role, we take the posting down. Apply now.",
    "You will lead hiring for this role's team as it grows. Apply now.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("classifyPage: duties about other jobs closing are not the posting closing (#1493)", () => {
  const page = (duty: string) => `TITLE: Recruiting Coordinator - Acme\n\nTEXT:\nAcme builds tools for teams.\nWhat you'll do\n${duty}`;
  it.each([
    "Confirm every requisition is closed out in Workday at offer acceptance.",
    "Make sure each requisition is closed in Greenhouse and the hiring team is told.",
    "Keep Salesforce clean: every opportunity is closed won or closed lost within 90 days.",
    "Report monthly on how quickly each role is closed.",
    "Make sure every role has been filled before the quarter ends.",
  ])("keeps %j open", (duty) => {
    expect(classifyPage(200, page(duty)).state).toBe("open");
  });

  it("still reads the posting's own closed line as gone", () => {
    expect(classifyPage(200, "TITLE: Acme\n\nTEXT:\nThis requisition is closed.").state).toBe("gone");
    expect(classifyPage(200, "TITLE: Acme\n\nTEXT:\nThis job is closed in all locations.").state).toBe("gone");
    expect(classifyPage(200, "TITLE: Acme\n\nTEXT:\nJob Closed").state).toBe("gone");
    expect(classifyPage(200, "TITLE: Acme\n\nTEXT:\nThis position has been filled.").state).toBe("gone");
  });

  it("reads 'does not exist or has been removed' and a 'Position Filled' line as gone (#2976)", () => {
    const body = "Senior Product Designer. You will own design systems and research. Requirements: 5 years of product design.";
    for (const notice of ["This job does not exist or has been removed.", "This job doesn't exist or was removed", "The position no longer exists, or has been filled.", "Position Filled", "Job filled.", "This role is now filled"])
      expect(classifyPage(200, `TITLE: Acme\n\nTEXT:\n${notice}\n${body}`).state, notice).toBe("gone");
    // Not a whole line, or not the job: a live posting.
    for (const duty of ["Position filled by an internal candidate in 2024, now reopened.", "Every role filled within 30 days is a win.", "Make sure each job is filled\nby Friday? No: this one is open."])
      expect(classifyPage(200, `TITLE: Acme\n\nTEXT:\n${body}\n${duty}\n${body}`).state, duty).toBe("open");
  });
});

describe("classifyPage: a job that changed work mode or city is still open (#1494)", () => {
  it.each([
    "Update (Nov 3): This role is no longer available as fully remote. It is now hybrid, three days a week in our New York office.",
    "Note: this position is no longer open as a remote role; candidates must be within commuting distance of Austin.",
    "This position is no longer available in Austin and is now based in Denver.",
    "This role is no longer available for remote candidates.",
  ])("keeps %j open", (line) => {
    expect(classifyPage(200, `TITLE: Designer - Acme\n\nTEXT:\n${line}\nWhat you'll do\nDesign things.`).state).toBe("open");
  });

  it("still reads a plain no longer available as gone", () => {
    expect(classifyPage(200, "TITLE: Acme\n\nTEXT:\nThis role is no longer available.").state).toBe("gone");
    expect(classifyPage(200, "TITLE: Acme\n\nTEXT:\nThis position is no longer available for applications.").state).toBe("gone");
  });
});

describe("duties about a page people can't find (#1553)", () => {
  const posting = (duty: string) =>
    `TITLE: Senior Content Designer at Acme\n\nTEXT:\nAcme is hiring a Senior Content Designer.\nWhat you'll do\n${duty}\nPartner with research and engineering.\nRequirements\n5+ years of content design.`;
  it.each([
    "Rework site navigation so customers who can't find the page they need get there in one click.",
    "Write error-state copy, like the message shown to users who couldn't find the page, across web and app.",
    "Write microcopy for empty states and the screen that says the page you're looking for doesn't exist.",
    "Help visitors who could not find the page.",
  ])("keeps %s open", (duty) => {
    expect(classifyPage(200, posting(duty)).state).toBe("open");
  });

  it.each([
    "Sorry, we couldn't find that page.",
    "We can't find the page you're looking for.",
    "We couldn’t find the page you were looking for. Go back to all jobs",
    "Oops! The page you're looking for doesn't exist.",
    "Sorry, the page you are looking for does not exist",
    "Hmm, we can't find this page",
  ])("still reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Acme Careers\n\nTEXT:\n${text}`).state).toBe("gone");
  });
});

describe("duties about a 404 screen or an expired posting (#1516)", () => {
  it.each([
    "Product Designer. Own our 404 page not found experience and empty states.",
    "Software Engineer\nPage not found errors are something you'll debug daily.",
    "Senior Designer. You will help fix 404 errors that are not found by crawlers.",
    "Customer Success. Help customers whose job posting expired renew it.",
    "Ops Manager. Make sure the listing has expired items cleaned up.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });

  it.each([
    "Page not found",
    "Page Not Found | Acme Careers",
    "404 - Page not found",
    "Oops! Page not found.\nGo back to all jobs",
    "Error 404: the page you requested doesn't exist.",
    "This job posting expired on 10/12/2026.",
    "This job has expired and is no longer accepting applications.",
    "Job posting expired",
  ])("still reads %s as closed", (text) => {
    expect(classifyPage(200, text).state).toBe("gone");
  });
});

describe("classifyPage: 'for this job posting' and 'every job posting' are not the posting closing (#1569)", () => {
  const page = (line: string) => `TITLE: Designer - Acme\n\nTEXT:\nAcme builds tools for teams.\n${line}\nWhat you'll do\nDesign things.`;
  it.each([
    "Visa sponsorship for this job posting is no longer available.",
    "Relocation support for this job opening is no longer available.",
    "Visa sponsorship for the role posting is no longer available.",
    "Make sure every job posting is closed in Greenhouse and the hiring team is told.",
    "Confirm each job opening has been filled before the quarter ends.",
  ])("keeps %j open", (line) => {
    expect(classifyPage(200, page(line)).state).toBe("open");
  });

  it("still reads the posting's own two-noun closed line as gone", () => {
    for (const line of [
      "This job posting is no longer available.",
      "This job opening is closed.",
      "This job posting has been filled.",
      "Sorry, this job posting is no longer active.",
    ])
      expect(classifyPage(200, `TITLE: Acme\n\nTEXT:\n${line}`).state, line).toBe("gone");
  });
});

describe("classifyPage: a job no longer available to some people is still open (#1589)", () => {
  it("keeps a posting that narrowed who may apply", () => {
    for (const t of [
      "This opportunity is no longer available to candidates outside the US.",
      "This position is no longer available to candidates requiring sponsorship.",
      "This role is no longer available for candidates who need a visa.",
      "This role is no longer available to applicants in Colorado.",
      "Note: No longer available to internal candidates.",
    ])
      expect(classifyPage(200, `Senior Designer\n${t}`).state, t).toBe("open");
  });
  it("still closes one that ended", () => {
    for (const t of ["This position is no longer available.", "This role is no longer available to apply.", "Sorry, no longer available."])
      expect(classifyPage(200, `Senior Designer\n${t}`).state, t).toBe("gone");
  });
});

describe("classifyPage: a duty about a closed-job screen is not the posting closing (#1591)", () => {
  it("keeps a job-board posting that describes such screens", () => {
    for (const t of [
      "Redesign the page that tells seekers this job has expired.",
      "Make sure a listing is no longer live once the role is filled, and tell candidates.",
      "You'll own the page where a job posting has expired and help users renew it.",
      "Build the banner that shows this position is no longer available, with similar roles below.",
    ])
      expect(classifyPage(200, `Product Designer, Jobs\n${t}`).state, t).toBe("open");
  });
  it("still closes the page's own message", () => {
    for (const t of ["This job has expired.", "This position is no longer available.", "Sorry, this job is closed.", "We're sorry, this listing is no longer active."])
      expect(classifyPage(200, `Product Designer\n${t}`).state, t).toBe("gone");
  });
});

describe("classifyPage: a closed message quoted as copy to write is not the posting closing (#1620)", () => {
  it("stays open when the phrase is quoted or given as an example", () => {
    for (const text of [
      "Content Designer. Write error messages like 'This job is no longer available'.",
      'Write the copy for screens such as "This position has been filled".',
      'Rewrite "Page not found" and "This job has expired" across the careers site.',
      "Own the empty states, like “This posting has expired”, for job seekers.",
      "Write the messages job seekers see, such as this job is no longer available, in plain words.",
    ])
      expect(classifyPage(200, text).state, text).toBe("open");
  });
  it("still closes on the page's own message", () => {
    for (const text of [
      "Sorry, this job is no longer available.",
      "Sorry! It seems like this position has been filled.",
      "Content Designer\nIt looks like this job is no longer available.",
      "Content Designer\nThis position has been filled. Browse other jobs like this one.",
    ])
      expect(classifyPage(200, text).state, text).toBe("gone");
  });
});

describe("past-tense closed wordings (#1692)", () => {
  it("reads 'the job you were looking for' as closed", () => {
    for (const msg of [
      "The page you were looking for doesn't exist.",
      "Sorry, the page you were looking for could not be found.",
      "The job you were looking for could not be found.",
      "The job you were looking for is no longer available.",
      "The job you were looking for has been filled.",
      "The position you were looking for has been removed.",
    ])
      expect(classifyPage(200, `Acme Careers\n${msg}\nSearch all jobs`).state, msg).toBe("gone");
  });

  it("still keeps a duty about such a page open", () => {
    const text = "Content Designer\nWrite microcopy for empty states and the screen that says the page you were looking for doesn't exist.";
    expect(classifyPage(200, text).state).toBe("open");
  });
});

describe("closed to new applicants, and a requested page that does not exist (#1754)", () => {
  it.each([
    "This job is closed to new applicants.",
    "This position is now closed to further applications.",
    "This role has been closed to new candidates.",
    "The page you requested does not exist.",
    "Sorry, the page you've requested doesn't exist",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}`).state).toBe("gone");
  });
  it.each([
    "This role is closed to new applicants from agencies.",
    "This role is closed to contractors.",
    "Once the position is closed to new applicants, we review every submission.",
    "You will fix the case where the page you requested does not exist and users land on a dead end.",
    "Build the screen that says the page you requested does not exist.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it.each(["Job not found", "Job not found.", "Oops! Job not found", "Job Not Found | Acme Careers"])("reads %s as closed", (text) => {
    expect(classifyPage(200, `Careers\n${text}\nBrowse other jobs`).state).toBe("gone");
  });
  it.each([
    "You will debug job not found errors in our ATS.",
    "Fix the bug where a job not found page shows a blank screen.",
    "Handle cases where the job is not found in the index.",
    "Root cause issues not found by QA.",
  ])("keeps a live posting that says %s open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("classifyPage: a closed line with no full stop, then a new sentence (#1765)", () => {
  it.each([
    "This position has been filled\nIf you are interested in other roles, see our careers page.",
    "Job no longer available\nIf you'd like, browse our other openings.",
    "This job has expired\nWhen new roles open, we post them here.",
  ])("closes %j", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer | Acme\nTEXT: ${text}`).state).toBe("gone");
  });
  it("keeps a duty whose condition wraps onto the next line", () => {
    expect(classifyPage(200, "Product Designer, Jobs\nMake sure a listing is no longer live\nonce the role is filled, and tell candidates.").state).toBe("open");
  });
});

describe("classifyPage: a closed notice that takes its own full stop, then an If or When sentence (#2873)", () => {
  it.each([
    "This job no longer exists. If you are interested in other roles, visit our careers page.",
    "This page cannot be found. If you typed the address, check the spelling.",
    "Sorry, we couldn't find the job you were looking for. When new roles open, they show up here.",
    "Position filled\nIf you are interested in other roles, see our careers page.",
    "This job no longer exists. Similar roles are now open.",
  ])("closes %j", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer | Acme\nTEXT:\n${text}`).state).toBe("gone");
  });
});

describe("classifyPage: unavailable, not accepting new applications, and one-line banners (#1800)", () => {
  it.each([
    "This job is unavailable",
    "This position is currently unavailable.",
    "Sorry, the job posting is unavailable!",
    "This job is not accepting new applications",
    "This position is currently not accepting applications.",
    "Position filled",
    "Job filled.",
    "This role has been filled",
    "Not accepting applications",
    "Not currently accepting applications.",
  ])("reads %j as closed", (text) => {
    expect(classifyPage(200, `Acme Careers\n${text}\nSee all jobs`).state).toBe("gone");
  });
  it.each([
    "This role is unavailable for visa sponsorship.",
    "The job is not accepting applications from agencies.",
    "This role is not accepting new applications via email; apply below.",
    "Once the position is filled, we close the posting.",
    "You will make sure a position filled in Workday shows on the board.",
    "We are not accepting applications from recruiters for this job.",
  ])("keeps %j open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it("leaves a temporarily unavailable page unknown, not closed", () => {
    expect(classifyPage(200, "Acme Careers\nThis position is temporarily unavailable.").state).toBe("unknown");
  });
});

describe("classifyPage: not available anymore, hiring paused, recruiting ended (#1864)", () => {
  it.each([
    "Oops! This job isn't available anymore",
    "This job isn’t available anymore.",
    "This position is not open any longer.",
    "Hiring for this role has paused",
    "Hiring for this position is currently on hold.",
    "Hiring is paused for this role.",
    "Recruiting for this position has ended",
    "Recruitment for this vacancy has now closed.",
    "The search for this role has concluded.",
    "This role is on hold.",
    // #2566
    "Hiring for this position has been put on hold.",
    "Recruiting for this role has been placed on hold.",
    "Hiring has been put on hold for this role.",
    "This role has been put on hold.",
    "The position has now been placed on hold",
  ])("reads %j as closed", (text) => {
    expect(classifyPage(200, `Acme Careers\n${text}\nSee all jobs`).state).toBe("gone");
  });
  it.each([
    "Visa sponsorship for this role isn't available anymore.",
    "Relocation support for this position is not available any longer.",
    "Hiring is paused for our Berlin office, but this team is growing.",
    "We paused hiring last year and are back.",
    "Recruiting for this role is open to agencies we work with.",
    "Recruitment for this position closed to contractors last month; employees only.",
    "You will put a role on hold in Greenhouse when a budget slips.",
    "If hiring for this role is paused, we will email you.",
    "This role has been put on hold until the budget is approved.",
    "If hiring for this role is put on hold, we will email you.",
  ])("keeps %j open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
});

describe("classifyPage: application window closed, closed to applications, no longer open (#1887)", () => {
  it.each([
    "The application window has closed.",
    "The window to apply has closed.",
    "The application period has ended.",
    "The application period for this job is over.",
    "This job is closed to applications.",
    "This role is now closed for applications.",
    "Closed for applications",
    "Applications are no longer open.",
    "Applications for this role are no longer open",
  ])("reads %j as closed", (text) => {
    expect(classifyPage(200, `Acme Careers\n${text}\nSee all jobs`).state).toBe("gone");
  });
  it.each([
    "Applications close on December 15.",
    "The application window closes Friday.",
    "The application period is open until March 1.",
    "This role is closed to applicants outside the EU, and open to everyone inside it.",
    "Applications are no longer open to agencies.",
    "Once the application window has closed, we review every application.",
    "You will tell candidates when the application window has closed.",
  ])("keeps %j open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
});

describe("classifyPage: job post, job advert, ended and filled (#1995)", () => {
  it.each([
    "This job post has been filled.",
    "This job post has been removed.",
    "This job post was removed by the employer.",
    "This job post has been deleted",
    "This job advert has been removed.",
    "The job post you are looking for has been removed.",
    "This posting has ended.",
    "This job posting has now ended.",
    "This job has ended.",
    "This listing has ended.",
    "This job is filled.",
    "This position is filled.",
    "This role is now filled.",
    "Hiring has ended for this position.",
  ])("reads %j as closed", (text) => {
    expect(classifyPage(200, `Acme Careers\n${text}\nSee all jobs`).state).toBe("gone");
  });
  it.each([
    "This position will stay open until the position is filled.",
    "Apply soon, before the role is filled.",
    "Once the role is filled, the posting comes down.",
    "Each job post was filled by a recruiter on your team.",
    "The position is filled on a rolling basis.",
    "Our contract for the role has ended and we are hiring it in house.",
    "You will review every job post that has been filled this quarter.",
    "Hiring has ended for this year's interns, and this role is open now.",
  ])("keeps %j open", (text) => {
    expect(classifyPage(200, `TITLE: Product Designer\nTEXT: ${text}`).state).toBe("open");
  });
});

describe("sentToBoardHome (#1928)", () => {
  it.each([
    ["https://breezy-hr.breezy.hr/p/0123456789ab-product-designer", "https://breezy-hr.breezy.hr/"],
    ["https://acme.bamboohr.com/careers/99", "https://acme.bamboohr.com/careers"],
    ["https://job-boards.greenhouse.io/acme/jobs/123", "https://www.job-boards.greenhouse.io/acme/"],
    ["https://acme.wd1.myworkdayjobs.com/External/job/NY/Designer_R1", "https://acme.wd1.myworkdayjobs.com/External"],
  ])("a job sent up to its board's list is gone: %s -> %s", (job, landed) => {
    expect(sentToBoardHome(job, landed)).toBe(true);
  });

  it.each([
    // a locale, an apply step or the same page
    ["https://acme.wd1.myworkdayjobs.com/External/job/NY/Designer_R1", "https://acme.wd1.myworkdayjobs.com/en-US/External/job/NY/Designer_R1"],
    ["https://acme.com/careers/jobs/123-designer", "https://acme.com/careers/jobs/123-designer/apply"],
    ["https://acme.breezy.hr/p/0123456789ab-designer", "https://acme.breezy.hr/p/0123456789ab-designer/"],
    // another host: a login page or the company's careers site
    ["https://acme.breezy.hr/p/0123456789ab-designer", "https://login.acme.com/"],
    ["https://acme.breezy.hr/p/0123456789ab-designer", "https://acme.com/"],
    // a list page sent to a shorter list proves nothing
    ["https://job-boards.greenhouse.io/acme/departments", "https://job-boards.greenhouse.io/acme"],
    // a parent path that isn't a list of jobs
    ["https://acme.com/careers/jobs/123-designer", "https://acme.com/careers/jobs/123"],
    ["not a url", "https://acme.breezy.hr/"],
  ])("anything else proves nothing: %s -> %s", (job, landed) => {
    expect(sentToBoardHome(job, landed)).toBe(false);
  });
});

describe("classifyPage: a limit on who may apply is not a closed job (#2130)", () => {
  it.each([
    "Acme is not currently accepting candidates who require visa sponsorship now or in the future.",
    "We are not currently accepting applicants who require visa sponsorship.",
    "At this time we are not currently accepting candidates in Colorado, Hawaii or Alaska.",
    "We are not accepting applications at this time for candidates who require sponsorship.",
    "This role is not accepting applicants who need visa sponsorship.",
    "We have stopped accepting candidates who require sponsorship for this role.",
    "We are not currently accepting candidates located outside the United States.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Senior Product Designer\nTEXT: ${text} Apply now.`).state).toBe("open");
  });

  it.each([
    "This position is not currently accepting applications.",
    "We are not accepting applications at this time.",
    "This job is not accepting new applications.",
    "We have stopped accepting applications for this job.",
    "We are not currently accepting applications for this role.",
  ])("still reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Senior Product Designer\nTEXT: ${text}`).state).toBe("gone");
  });
});

describe("classifyPage: inactive, deactivated, unlisted and filled wordings (#2150)", () => {
  it.each([
    "This job is inactive.",
    "This position is inactive.",
    "TITLE: Designer\nThis job posting is inactive",
    "This job has been deactivated.",
    "This job posting has been deactivated by the employer.",
    "The job you're looking for isn't available anymore.",
    "The job you were looking for is not available anymore.",
    "This job is no longer listed.",
    "This job has been unlisted.",
    "We've filled this position.",
    "Thanks for your interest. We have already filled this role.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "This role is inactive until Q2 planning wraps, then it reopens.",
    "You will clean up deactivated accounts. The job has been deactivated in the old system and moved here.",
    "We've filled this role twice before and know what good looks like.",
    "Once we've filled this position, the posting comes down.",
    "Accessibility for users whose job listing is inactive matters to us.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: can't find the job, no longer published, taken offline (#2252)", () => {
  it.each([
    "We couldn't find the job you were looking for.",
    "Sorry, we can't find that job.",
    "Oops! We cannot find the position you're looking for",
    "We were unable to find the job you requested.",
    "This job is no longer published.",
    "This job has been taken offline.",
    "TITLE: Designer\nThis job posting was taken offline by the employer",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "Candidates who can't find the job they want leave. You will fix that.",
    "We can't find the job title in our system? Tell us and we'll add it.",
    "If we can't find that job, we post a new one.",
    "This job is no longer published on LinkedIn; apply here.",
    "The old site was taken offline last year.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: no longer accepted, closing date passed, advertisement expired (#2157)", () => {
  const page = (line: string) => `Senior Product Designer\nAcme\n${line}\nSee our other open roles`;

  it.each([
    "Applications are no longer accepted for this position.",
    "Applications are no longer accepted.",
    "Applications for this vacancy are no longer accepted.",
    "The closing date for this vacancy has passed.",
    "The closing date for this job has passed.",
    "The closing date for applications has now passed.",
    "The closing date has passed.",
    "This job advertisement has expired.",
    "This advertisement has expired.",
    "This job advertisement has closed.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, page(t)).state).toBe("gone");
  });

  it.each([
    "Applications are no longer accepted by email; apply on this page.",
    "Closing date: December 31, 2026.",
    "Closing date for applications: 31 January 2027.",
    "Applications close when the closing date passes.",
    "You will write job advertisements and track when each has expired or closed.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, page(t)).state).toBe("open");
  });
});

describe("classifyPage: only one way to apply closed (#2597)", () => {
  const page = (line: string) => `Senior Product Designer\nAcme\n${line}\nSee our other open roles`;

  it.each([
    "Paper applications are no longer accepted. Please apply online.",
    "Emailed applications are no longer accepted. Click Apply below.",
    "Faxed or mailed applications are no longer accepted.",
    "Hard copy applications are no longer accepted.",
    "Walk-in applications are no longer accepted.",
    "Applications are no longer accepted in person.",
    "Paper applications are no longer available. Apply online.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, page(t)).state).toBe("open");
  });

  it.each(["All applications are no longer accepted.", "Applications are no longer available.", "Online applications are no longer accepted."])(
    "still reads %j as gone",
    (t) => {
      expect(classifyPage(200, page(t)).state).toBe("gone");
    },
  );
});

describe("'Role not found' and the other job nouns read as gone (#2281)", () => {
  it.each(["Role not found", "Vacancy not found", "Opening not found", "Listing not found", "Requisition not found", "Role Not Found | Acme Careers", "Oops! Vacancy not found.\nSee all jobs"])("closes %s", (t) => {
    expect(classifyPage(200, `Acme Careers. ${t}.\nPrivacy. Terms.`).state).toBe("gone");
  });

  it.each([
    "Platform Engineer. Debug role not found errors in our IAM service.",
    "Support Lead. Help hiring managers when a listing not found in search needs reindexing.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, text).state).toBe("open");
  });
});

describe("'The job you requested was not found' reads as gone (#2558)", () => {
  it.each([
    "The job you requested was not found.",
    "Sorry, the job you are looking for was not found.",
    "Oops! The position you're looking for was not found\nSee all jobs",
    "The job posting you have requested was not found.",
    "Acme Careers\nThe requisition you were looking for is not found",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "Senior Designer. Fix the screen where the job you are looking for was not found.",
    "Support Lead. When the job you requested was not found in search, reindex it.",
    "Platform Engineer. Make sure the page you requested was not found in the cache before you fetch it again.",
  ])("keeps %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("'This job is archived' and 'This job is paused' read as gone (#2559)", () => {
  it.each([
    "This job is archived.",
    "Acme Careers\nThis job is paused\nSee other jobs",
    "This role has been paused.",
    "Sorry, this position is currently paused.",
    "This job posting is archived",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "Senior Designer. This role is paused until Q2 while we close the funding round.",
    "Ops Lead. Make sure the job is archived in Greenhouse once it is filled.",
    "Recruiter. When this job is paused, tell the candidates.",
  ])("keeps %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: not-available banner, requisition you are looking for, moved or no longer exists (#2373)", () => {
  it.each([
    "Job Not Available\nSearch other jobs",
    "Senior Designer\nPosition not available\n",
    "The requisition you are looking for has been closed or is no longer available.",
    "The opening you are looking for is no longer available.",
    "Oops, the page you're looking for has moved or no longer exists.",
    "The page you are looking for may have been moved or does not exist.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "Senior Designer\nJob not available to contractors; full-time only.",
    "Relocation: not available\nThis role is hybrid in NYC.",
    "You will own the requisition you are looking for in Workday and keep it open.",
    "Fix the screen where the page you're looking for has moved or no longer exists.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: a not-found question is a prompt, not a verdict (#2378)", () => {
  const live = (line: string) => `${line}\nSenior Product Designer\nAcme is hiring a Senior Product Designer to lead checkout. Apply now.`;

  it.each(["Job not found? Use our search.", "Position not found? Contact our recruiters.", "Role not found ? Browse all teams"])("leaves %j open", (t) => {
    expect(classifyPage(200, live(t)).state).toBe("open");
  });

  it.each(["Job not found", "Job not found.", "Sorry! Role not found!", "Requisition not found\nSearch jobs", "This position was not found."])("still reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });
});

describe("classifyPage: job unavailable, may have been removed or filled, no longer listed on the site (#2398)", () => {
  it.each([
    "Job unavailable",
    "Job unavailable\nThis job may have been removed or filled.",
    "This job may have been removed or filled.",
    "Sorry, this position may have been filled or removed.",
    "The role might have been closed.",
    "This position is no longer listed on our careers site.",
    "This job is no longer listed on the job board.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "This job may have been posted on other sites as well. Apply now.",
    "Senior Designer\nJob unavailable to contractors; full-time only.",
    "This role is no longer listed as remote on our careers site, it is hybrid. Apply now.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: has already been filled, advert no longer available (#2461)", () => {
  it.each([
    "Sorry, the position you are looking for has already been filled.\nSimilar jobs",
    "The job you were looking for has now been removed.",
    "This advert is no longer available.\nSimilar jobs",
    "Sorry, this advertisement is no longer available.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "This advert is no longer available to contractors.",
    "Visa sponsorship for this advert is no longer available.",
    "You will own the requisition you are looking for and close it once it has already been reviewed.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: the employer has closed this job (#2475)", () => {
  it.each([
    "The employer has closed this job.",
    "The recruiter has closed this job.\nSimilar jobs",
    "The hiring company has closed this job posting.",
    "Sorry, the employer has removed this listing.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "Make sure the recruiter has closed the requisition in Workday.",
    "You will check the hiring manager has filled this role's interview panel before the onsite.",
    "If the employer has closed this job, we will email you.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: a status label says the job is closed (#2493)", () => {
  const page = (label: string) => `${label}\nSenior Product Designer\nDenver, CO\nWe are hiring a designer to lead our patient app.`;
  it.each([
    "Job Status: Closed",
    "Status: Filled",
    "Posting Status: Expired",
    "Requisition status: Closed",
    "Position Status: Cancelled",
    "Job Status\nClosed",
    "Position cancelled",
    "This position has been withdrawn.",
  ])("reads %j as gone", (label) => {
    expect(classifyPage(200, page(label)).state).toBe("gone");
  });

  it.each([
    "Job Status: Open",
    "Status: Accepting applications",
    "Application status: Closed",
    "Visa status: expired",
    "Job Status: Closed Date 12/31/2026",
    "Ask about your application status: closed-loop feedback within 48 hours.",
  ])("leaves %j open", (label) => {
    expect(classifyPage(200, page(label)).state).toBe("open");
  });
});

describe("classifyPage: a deactivated headline, the requested job, closed submissions (#2581)", () => {
  it.each([
    "Job posting has been deactivated",
    "TITLE: Designer\nJob posting has been deactivated.",
    "Sorry! Position has been deactivated by the employer.",
    "The requested job could not be found.",
    "The requested page cannot be found",
    "Submissions for this role are closed",
    "Submissions are now closed.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "Submissions for this role are closed to agencies.",
    "You will clean up deactivated accounts. The job has been deactivated in the old system and moved here.",
    "Your job posting has been deactivated in error? Our support team can help.",
    "Make sure the requested job can be found by search engines.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("closed notices in German, French, Spanish, Italian, Dutch and Portuguese (#2587)", () => {
  it.each([
    "Diese Stelle ist leider nicht mehr verfügbar.",
    "Diese Stellenanzeige ist nicht mehr aktiv.",
    "Die Stelle wurde bereits besetzt.",
    "Das Stellenangebot ist abgelaufen.",
    "Cette offre n'est plus disponible.",
    "Cette offre d'emploi a expiré.",
    "Le poste a été pourvu.",
    "Esta vacante ya no está disponible.",
    "Esta oferta ha caducado",
    "El puesto ha sido cubierto.",
    "Questa offerta non è più disponibile",
    "L'annuncio è scaduto.",
    "Deze vacature is niet meer beschikbaar",
    "Deze vacature is verlopen",
    "Esta vaga não está mais disponível",
    "Esta vaga já foi preenchida.",
    "Vaga encerrada",
    "Stelle besetzt\nÄhnliche Jobs",
  ])("reads %s as closed", (text) => {
    expect(classifyPage(200, `TITLE: Senior Designer\nTEXT: ${text}`).state).toBe("gone");
  });
  it.each([
    "Die Stelle ist ab sofort zu besetzen. Jetzt bewerben.",
    "Visa-Sponsoring ist nicht mehr verfügbar. Jetzt bewerben.",
    "Diese Stelle ist unbefristet und in Vollzeit.",
    "Cette offre est ouverte jusqu'au 31 janvier.",
    "La vacante está disponible para trabajo remoto.",
    "Esta vaga está aberta a pessoas de todo o Brasil.",
    "Vaga aberta\nCandidate-se",
    "Deze vacature is geschikt voor starters.",
    "Questa posizione è aperta a candidati junior.",
  ])("keeps %s open", (text) => {
    expect(classifyPage(200, `TITLE: Senior Designer\nTEXT: ${text}`).state).toBe("open");
  });
  // A limit on who may apply or how is not a closed job (#2598).
  it.each([
    "Este puesto no está disponible para trabajo remoto.",
    "Este puesto no está disponible para candidatos fuera de España.",
    "Esta vacante no está disponible en modalidad remota; es presencial en Madrid.",
    "Esta vaga não está disponível para candidatos de fora do Brasil.",
    "Questa posizione non è più disponibile in modalità remota.",
    "Ce poste n'est plus disponible en télétravail.",
    "Ce poste n'est plus ouvert au télétravail complet.",
    "Deze vacature is niet meer beschikbaar voor freelancers.",
    "Diese Stelle ist nicht mehr verfügbar für Bewerber aus dem Ausland.",
  ])("keeps %s open (#2598)", (text) => {
    expect(classifyPage(200, `TITLE: Senior Designer\nTEXT: ${text}`).state).toBe("open");
  });
  it.each(["Le poste a été pourvu en interne.", "Esta vacante ya no está disponible. Ver otras ofertas.", "Diese Stelle ist nicht mehr verfügbar\nÄhnliche Jobs"])(
    "still reads %s as closed (#2598)",
    (text) => {
      expect(classifyPage(200, `TITLE: Senior Designer\nTEXT: ${text}`).state).toBe("gone");
    },
  );
});

describe("classifyPage: a job offer has expired, not available any more, not open for applications (#2608)", () => {
  it.each([
    "This job offer has expired.",
    "This offer is no longer available.",
    "Sorry, this job offer is no longer online.",
    "The job offer has been filled.",
    "Unfortunately, this job is not available any more.",
    "This position is not available any more",
    "This job is not open for applications.",
    "This role is currently not open for new applications.",
  ])("reads %j as gone", (t) => {
    expect(classifyPage(200, t).state).toBe("gone");
  });

  it.each([
    "What we offer: a hybrid role. This job offers remote work.",
    "If you decline within 5 days, the offer is no longer valid.",
    "The offer is no longer available after the start date passes, so plan ahead.",
    "Our offer is no longer available to agencies.",
    "This job is not open for applications until March 1.",
    "This role is not open to applicants who need sponsorship.",
    "Sponsorship for this role is not available any more.",
    "Sponsorship for this role is not available.",
    "Relocation for this job is not open for applications.",
  ])("leaves %j open", (t) => {
    expect(classifyPage(200, t).state).toBe("open");
  });
});

describe("classifyPage: hiring closed for this role, no longer being recruited, an Expired job banner (#2743)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of ["Hiring is closed for this role.", "Recruiting is closed for this position.", "Recruitment is now closed for this vacancy.", "This position is no longer being recruited.", "This role is no longer being advertised.", "This position is no longer being recruited for.", "Expired job", "Expired posting", "Expired job listing"])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of ["Hiring is closed for our Berlin office, but open here.", "This role is no longer being recruited through agencies.", "Expired jobs", "View expired job alerts", "Once hiring is closed for this role, we will email you."])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: no longer accepting new, further or any applications (#2766)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of ["This job is no longer accepting new applications.", "This role is no longer accepting further applications.", "We're no longer accepting new applications for this role.", "This job is no longer accepting any applications.", "This posting is no longer accepting new candidates.", "No longer accepting additional applicants"])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of ["This job is no longer accepting new applications from recruiters.", "We are no longer accepting new applications by email; apply on this page.", "We're no longer accepting new applications through agencies.", "Once we are no longer accepting new applications, we will email you."])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: no longer taking, receiving or reviewing applications (#2767)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of ["This job is no longer taking applications.", "This role is no longer taking applications.", "We're not taking applications for this role anymore.", "Not taking applications", "This job is no longer receiving applications.", "We are no longer reviewing applications for this role.", "This position is not taking new applications."])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of ["We are no longer taking applications by email; apply below.", "This role is no longer taking applications from agencies.", "We're not taking applications at this time from third-party recruiters.", "Once we are no longer reviewing applications, we will email every candidate."])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: this job is gone or has disappeared (#2768)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of ["This job is gone.", "This position is gone", "This job has disappeared.", "Looks like this job has disappeared!", "Hmm, this job seems to have disappeared.", "Oops, this job is gone.", "The role has vanished."])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of ["The legacy app is gone, and you'll help build what replaces it.", "Paper forms have disappeared from our workflow.", "The old role is gone and this new one replaces it.", "The job is gone from our old site, so apply here.", "Once this role is gone, we will repost it."])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("boardSaysClosed", () => {
  it("reads the closed mark on any address along the way, and nothing else", () => {
    expect(boardSaysClosed("https://job-boards.greenhouse.io/acme?error=true")).toBe(true);
    expect(boardSaysClosed("https://acme.com/careers", ["https://job-boards.greenhouse.io/acme?error=true"])).toBe(true);
    expect(boardSaysClosed("https://job-boards.greenhouse.io/acme/jobs/123")).toBe(false);
    expect(boardSaysClosed("https://acme.com/jobs?error=trueish")).toBe(false);
  });
});

describe("classifyPage: you can no longer apply, no longer recruiting, hiring process ended (#2784)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of ["You can no longer apply for this job.", "You can no longer apply to this position.", "Sorry, you are no longer able to apply for this role.", "This role is no longer recruiting.", "This position is no longer hiring", "The hiring process for this role has ended.", "The recruitment process for this vacancy has closed."])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of ["You can no longer apply to this job by email; use the form below.", "You can no longer apply for this role through agencies.", "Our team is no longer hiring contractors.", "This role is no longer recruiting through LinkedIn, so apply here.", "The hiring process for this role has four steps."])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: the job you selected or applied for, and is unavailable (#2785)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of ["The job you were looking for is unavailable.", "The page you are looking for is unavailable.", "The position you selected has been filled.", "The job you have selected is no longer available.", "The position you applied for is unavailable.", "Sorry, the role you're looking for is currently unavailable"])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of ["The role you applied for is unavailable to view until we reply.", "If the job you selected is unavailable in your region, contact us.", "The position you selected will be reviewed by the hiring team."])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: we've closed this role, hiring completed, not hiring anymore, this job ended (#2803)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of [
      "We've closed this role.",
      "We have closed this position.",
      "Hiring has been completed for this role.",
      "Recruiting is complete for this position.",
      "We are not hiring for this role anymore.",
      "We're not hiring for this position any longer.",
      "This job ended.",
      "This posting ended.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of [
      "We've closed this role's first interview round; apply for the second.",
      "Once we have closed the role, you will onboard in two weeks.",
      "We're not hiring for this role in Berlin, only in Paris.",
      "Hiring has been completed for our Berlin office, so this role is in Paris.",
      "The contract for this job ended in 2023 and we now hire full time.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: hiring finished, no longer considering, stopped receiving, on hold indefinitely, expired days ago (#2821)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of [
      "Hiring for this role has finished.",
      "Recruiting has finished for this position.",
      "We are no longer considering applications for this role.",
      "We have stopped receiving applications for this role.",
      "We've stopped taking applications for this position.",
      "This position has been put on hold indefinitely.",
      "This role is on hold indefinitely.",
      "This job posting expired 3 days ago.",
      "This listing expired a week ago.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of [
      "We are no longer considering applications from agencies.",
      "We have stopped receiving applications by email; apply on this page.",
      "This role is on hold until Q2.",
      "Hiring for this role has finished its first round; final interviews are next week.",
      "Once hiring for this role has finished, you will onboard in two weeks.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: a job named an ad, internship, contract, assignment, gig or competition (#2887)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of [
      "This ad has expired.",
      "This ad is no longer available.",
      "Sorry, this ad has been removed.",
      "This ad has been deleted.",
      "This ad is closed.",
      "This job ad was removed by the advertiser.",
      "The ad you are looking for has expired.",
      "This assignment has been filled.",
      "This contract has been filled.",
      "This contract role is no longer available.",
      "This internship is no longer available.",
      "This internship has been filled.",
      "This gig is no longer available.",
      "This assignment was filled by the agency.",
      "This competition is closed.",
      "This competition has now closed.",
      "This job competition has been cancelled.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of [
      "You'll make sure the campaign runs after our TV ad was removed from air.",
      "This contract has been filled by a vendor before; now we're hiring in-house.",
      "This competition is closed to external applicants.",
      "This internship is no longer available as fully remote.",
      "Once this assignment has been filled, the posting will be removed.",
      "You will check that this ad is no longer live after each campaign.",
      "We run ads; a notice that says this ad has expired is one you'll write.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("classifyPage: contractions, and applications not being accepted or paused (#2913)", () => {
  const page = (line: string) => `Senior Product Designer\nAbout the role\nYou will lead design for our platform.\n${line}\nApply now`;
  it("reads these as gone", () => {
    for (const line of [
      "This job isn't accepting applications.",
      "This job isn’t accepting applications.",
      "We aren't accepting applications for this role.",
      "This job's been filled.",
      "This position’s been closed.",
      "This role's been removed.",
      "We can not find the job you are looking for.",
      "Applications are not being accepted at this time.",
      "Applications for this role are no longer being accepted.",
      "Applications are paused for this role.",
      "Applications for this job are on hold.",
      "Applications have been paused.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("gone");
  });
  it("leaves the open look-alikes open", () => {
    for (const line of [
      "This job isn't accepting applications from agencies.",
      "We aren't accepting applications by email; apply on this page.",
      "Applications are not being accepted from third-party recruiters.",
      "Applications are not being accepted for candidates who require sponsorship.",
      "Applications are paused until January 5, then we review every one.",
      "Applications are paused for our Berlin office, but this team is hiring.",
      "If this job's been filled, we will email you.",
      "Sponsorship for this role isn't available.",
      "Our team hasn't stopped growing since 2019.",
    ])
      expect(classifyPage(200, page(line)).state, line).toBe("open");
  });
});

describe("sentToBoardHome: a closed UKG posting sent up to its board (#2953)", () => {
  it("reads the redirect as gone", () => {
    const board = "https://recruiting.ultipro.com/ACM1000ACME/JobBoard/1234abcd-1234-1234-1234-123456789abc";
    expect(sentToBoardHome(`${board}/OpportunityDetail?opportunityId=bbbbbbbb-1234-1234-1234-123456789abc`, `${board}/`)).toBe(true);
  });
});

describe("a notice that the hire is made is a closed posting (#3045)", () => {
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "We've hired for this role.",
    "We have hired for this position.",
    "We’ve now hired for this job!",
    "This role has been hired.",
    "This position has been hired for.",
    "We've found our candidate for this role.",
    "We have found the right candidate for this position.",
    "We have made a hire for this role.",
    "Thank you for your interest. We have hired for this role",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "").state).toBe("gone");
  });
  it.each([
    "We have hired for this role before and loved the results.",
    "Once we have hired for this role, we will contact all applicants.",
    "If we have found the right candidate, we will let you know.",
    "We've hired for this role in London and now need someone in New York.",
    "The person we have hired for this role will lead the team.",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "").state).toBe("open");
  });
});

describe("a deadline still ahead is not a closed notice (#2978)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "Deadline: applications are closed on 30 January 2027.",
    "Applications are closed at 11:59pm on January 30.",
    "Applications are closed at 11:59 p.m. on Jan. 30, 2027.",
    "This posting is closed on 2027-01-30.",
    "Applications are closed by the 15th of January 2027.",
    "Applications are closed on 01/31/2027.",
    "Applications are closed on 31/01/2027.",
    "Applications are closed end of January 2027.",
    "Applications are closed in February 2027.",
    // A two-digit year or dashes (#3041).
    "Applications are closed on 01/30/27.",
    "Applications are closed on 30.01.27.",
    "Applications are closed on 01-30-2027.",
    // Year first with slashes or dots (#3093).
    "Applications are closed on 2027/01/30.",
    "This posting is closed on 2027.1.30.",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
  it.each([
    "Applications are closed on 1 December 2026.",
    "Applications closed on December 1.",
    "This position was closed on 2026-11-30.",
    "Applications are closed.",
    "Applications are closed on 12/01/2026.",
    "Applications are closed in November 2026.",
    "This job is no longer available. Applications are closed at this time.",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("gone");
  });
});

describe("a deadline to apply that went by is a closed posting (#2991)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "Application deadline: November 30, 2026",
    "Apply by December 1, 2026.",
    "Applications close 1 December 2026.",
    "Applications close on Friday, December 4, 2026.",
    "Deadline: 2026-12-01",
    "Closing date: 30th November 2026",
    "Closing Date: 15 Nov 2026",
    "Deadline to apply: Dec. 1, 2026",
    "Applications must be received by November 15, 2026.",
    "Closing date: 11/30/2026",
    "Closing date: 30/11/2026",
    // A two-digit year or dashes (#3041).
    "Application deadline: 12/20/26",
    "Application deadline: 12/20/26 11:59 PM",
    "Closing date: 20.12.26",
    "Closing date: 12-20-2026",
    // Year first with slashes or dots (#3093).
    "Closing date: 2026/12/20",
    "Application deadline: 2026/12/01",
    "Apply by 2026.12.01",
    "Closing date: 2026/9/5",
    // A time of day before the date (#3095).
    "Applications close at midnight on 1 December 2026.",
    "Applications close at 5pm on December 1, 2026.",
    "Applications close at 11:59 p.m. ET on December 1, 2026.",
    "Closing date: 11:59 pm, 1 December 2026",
    "Apply by noon on 12/01/2026.",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now)).toEqual({ state: "gone", reason: "the deadline to apply went by" });
  });
  it.each([
    // Still ahead, today, yesterday's end of day, or no year.
    "Application deadline: January 15, 2027",
    "Closing date: 2027-01-10",
    "Apply by December 25, 2026.",
    "Apply by December 24, 2026.",
    "Applications close 1 December.",
    // "01/12/2026" may be 12 January or 1 December: only past once both readings are.
    "Closing date: 12/25/2026",
    "Closing date: 01/12/2027",
    "Closing date: 12/25/26",
    "Closing date: 01/12/27",
    // Not a date: part of a longer run of numbers (#3041).
    "Closing date: 12-20-26-4410",
    "Closing date: 2027/01/20",
    "Apply by 2026.12.24",
    "Closing date: 2026/12/20/4410",
    "Applications close at midnight on 15 January 2027.",
    "Applications close at 5pm on December 25, 2026.",
    "Apply by 1.2.26.4 of the handbook.",
    // Moved, soft or a condition.
    "Application deadline: November 30, 2026 (extended to January 15, 2027)",
    "Apply by December 1, 2026 for priority consideration; applications reviewed until the position is filled.",
    "Applications close 1 December 2026, or when we find the right person.",
    // A deadline that is not for applying.
    "You will ship the redesign by the project deadline: November 30, 2026.",
    "Our last campaign had a deadline of November 30, 2026.",
    "Posted: November 30, 2026",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
  it("leaves a deadline in an example of copy to write alone", () => {
    expect(classifyPage(200, page("Write banners like 'Apply by December 1, 2026' for the careers site."), "", [], now).state).toBe("open");
  });
});

describe("a day with no year after a notice that already happened is past (#2983)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "This job closed on January 5.",
    "This posting expired on 5 January.",
    "This position was filled on January 3.",
    "Applications closed on 5 January.",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("gone");
  });
  it.each([
    "Applications are closed at 11:59pm on January 30.",
    "Applications are now closed on 30 January.",
    "This job closed on January 5, 2027.",
    "This posting expired on 2027-01-05.",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
});

describe("applications closed in a month and year (#2980)", () => {
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each(["Applications closed in November 2026.", "Application closed in Nov. 2026.", "Applications closed in September, 2026."])("closed: %s", (s) => {
    expect(classifyPage(200, page(s)).state).toBe("gone");
  });
  it.each(["Applications close in February 2027.", "Applications closed in record time last year; this role is new."])("open: %s", (s) => {
    expect(classifyPage(200, page(s)).state).toBe("open");
  });
});

describe("'at this time' and 'as of' after 'no longer available' still close (#2985)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "This job is no longer available at this time.",
    "This role is no longer available at the moment.",
    "This position is no longer available at present.",
    "This position is no longer available as of today.",
    "This job is no longer available as of 2 January 2026.",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("gone");
  });
  it.each([
    "This role is no longer available in Austin; it is now remote.",
    "This role is no longer available as fully remote.",
    "This role is no longer available at our Austin office.",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
});

describe("more ways a posting names its deadline to apply (#3025)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "Accepting applications until November 1, 2026",
    "We will accept applications through 11/01/2026.",
    "Applications accepted through November 30, 2026.",
    "Applications will be accepted until 1 December 2026.",
    "Last day to apply: 2026-11-15",
    "The last day to apply is November 15, 2026.",
    "Posting close date: November 20, 2026",
    "Job posting end date: 2026-11-30",
    "Application close date: 30/11/2026",
    "Posting closes 30 November 2026",
    "Position closing date: Nov 15, 2026",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now)).toEqual({ state: "gone", reason: "the deadline to apply went by" });
  });
  it.each([
    "Accepting applications until January 15, 2027",
    "Accepting applications until filled",
    "Accepting applications until November 1, 2026, then on a rolling basis.",
    "Last day to apply: 2027-01-10",
    "Posting close date: December 24, 2026",
    "Job posting end date: none",
    "Posting closes 1 December",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
});

describe("a past date after 'no later than' is a closed posting (#3076)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "Submit applications no later than December 1, 2026.",
    "Please submit your application no later than 12/01/2026.",
    "Applications must be received no later than 1 December 2026.",
    "Applications must be submitted no later than 2026-11-30.",
    "Applications are due no later than November 30, 2026.",
    "Apply no later than Nov 15, 2026",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now)).toEqual({ state: "gone", reason: "the deadline to apply went by" });
  });
  it.each([
    "Submit applications no later than January 15, 2027.",
    "Applications must be received no later than December 1, 2026 for priority consideration.",
    "Submit applications no later than December 1, 2026 (extended to January 31, 2027).",
    "The start date is no later than December 1, 2026.",
    "Submit applications no later than the end of the month.",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
});

describe("a past date after 'Closes:', 'Expires:', 'Valid through:' and like labels is a closed posting (#3051)", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const page = (s: string) => `Senior Product Designer\nAcme Inc. New York, NY\nAbout the role\nYou will design things.\n${s}\nApply now`;
  it.each([
    "Closes: 12/01/2026",
    "Closes: 1 Dec 2026",
    "Closing: December 1, 2026",
    "Close date: 12/01/2026",
    "Job close date: 12/01/2026",
    "Requisition closing date: 2026-12-01",
    "Expires: 12/01/2026",
    "Expiration date: 12/01/2026",
    "Expiry date: 1 December 2026",
    "Valid through: 2026-12-01",
    "Valid until: December 1, 2026",
    "Open until: December 1, 2026",
    // Who or what closes, no colon, or a dash for the colon (#3094).
    "This vacancy closes on 1 December 2026.",
    "Vacancy closes: 1 December 2026",
    "Job closes: 12/01/2026",
    "Role closes on 1 December 2026",
    "Position closes: December 1, 2026",
    "Ad closes: 1 December 2026",
    "Advert closes: 1 December 2026",
    "Advertisement closing date: 1 December 2026",
    "Listing closes 1 December 2026",
    "Closes 20 Dec 2026",
    "Closes on 1 December 2026",
    "Closing Date - 1 December 2026",
    "Deadline - December 1, 2026",
    "Deadline – December 1, 2026",
    "Date closing: 1 December 2026",
  ])("closed: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now)).toEqual({ state: "gone", reason: "the deadline to apply went by" });
  });
  it.each([
    "Closes: January 15, 2027",
    "Expires: 2027-01-31",
    "Open until: filled",
    "Valid through: 2026-12-24",
    "End date: 12/01/2026",
    "Contract end date: 12/01/2026",
    "You will lead the launch, which closes: December 1, 2026 was the old date.",
    "The program closes 12/01/2026 for new members.",
    "Vacancy closes: January 15, 2027",
    "Closes 15 Jan 2027",
    "Closing Date - 15 January 2027",
    "Project deadline - December 1, 2026",
    "The program closes 1 December 2026 for enrollment.",
    "Closes 12 deals a month on average.",
    "Deadline-driven work shipped by 12/01/2026.",
  ])("open: %s", (s) => {
    expect(classifyPage(200, page(s), "", [], now).state).toBe("open");
  });
});
