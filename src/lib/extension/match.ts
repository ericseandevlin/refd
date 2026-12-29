/**
 * Tell whether the page open in the browser is the job an application is for (#169).
 * A company's careers page often embeds the ATS form in an iframe, so the same job shows up under
 * several URLs: juniperworks.com/...?gh_jid=8000123, job-boards.greenhouse.io/embed/job_app?token=8000123,
 * boards.greenhouse.io/juniperworks/jobs/8000123. All of them reduce to one key.
 */
/** A URL part decoded, or as written when it holds a bad escape ("100%-Commission", "%E9"): never a URIError (#1162). */
export const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function jobKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const gh = u.searchParams.get("gh_jid") ?? (/greenhouse\.io$/.test(host) ? (u.searchParams.get("token") ?? u.pathname.match(/\/jobs\/(\d+)/)?.[1]) : null);
  if (gh && /^\d+$/.test(gh)) return `greenhouse:${gh}`;
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  // Company pages that embed Ashby name the job in ?ashby_jid=, like Greenhouse's gh_jid (#639).
  const ashbyJid = u.searchParams.get("ashby_jid")?.match(UUID)?.[0];
  if (ashbyJid) return `ashby:${ashbyJid.toLowerCase()}`;
  const uuid = u.pathname.match(UUID)?.[0];
  if (uuid && /(ashbyhq\.com|lever\.co)$/.test(host)) return `${host.includes("ashby") ? "ashby" : "lever"}:${uuid.toLowerCase()}`;
  // Rippling (#1901): ats.rippling.com/[<locale>/]<company>/jobs/<uuid>, the form at .../apply. The UUID names the job.
  const rippling = /(^|\.)rippling\.com$/.test(host) && u.pathname.match(new RegExp(`^(?:/[a-z]{2}(?:-[a-z]{2})?)?/[^/]+/jobs/(${UUID.source})(?:/apply)?/?$`, "i"))?.[1];
  if (rippling) return `rippling:${rippling.toLowerCase()}`;
  // Pinpoint (#2955): <company>.pinpointhq.com/[<locale>/]postings/<id>, the form at .../applications/new. A locale may come
  // first or not, so the host and the posting ID name the job.
  const pinpoint = /(^|\.)pinpointhq\.com$/.test(host) && u.pathname.match(/^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/postings\/([^/]+)(?:\/applications\/new)?\/?$/i)?.[1];
  if (pinpoint) return `pinpoint:${host}:${safeDecode(pinpoint).toLowerCase()}`;
  // Eightfold (#2955): <company>.eightfold.ai/careers/job/<pid> and /careers?pid=<pid>, the form at /careers/apply?pid=<pid>.
  const eightfold =
    /(^|\.)eightfold\.ai$/.test(host) &&
    (u.pathname.match(/^\/careers\/job\/(\d+)\/?$/i)?.[1] ?? (/^\/careers(?:\/apply)?\/?$/i.test(u.pathname) ? u.searchParams.get("pid")?.match(/^\d+$/)?.[0] : undefined));
  if (eightfold) return `eightfold:${host}:${eightfold}`;
  // Workday (#622): the form is at .../job/<location>/<title>_R123/apply/applyManually, with or without a locale prefix.
  // A title that starts with "Apply" ("Apply-Engineer_R5") is the job, not the apply step (1107).
  // wdN.myworkdaysite.com/recruiting/<tenant>/... serves many employers, so the tenant joins the key (#666).
  const wdHost = /myworkdayjobs\.com$/.test(host) ? host : /myworkdaysite\.com$/.test(host) ? `${host}/${u.pathname.match(/\/recruiting\/([^/]+)/i)?.[1]?.toLowerCase() ?? ""}` : null;
  const wd = wdHost && u.pathname.match(/\/(?:job|details)\/(?:[^/]+\/)*?([^/]+)\/*(?:\/apply(?:\/.*)?)?$/i)?.[1];
  if (wd) return `workday:${wdHost}:${safeDecode(wd).toLowerCase()}`;
  // iCIMS (#852): careers-acme.icims.com/jobs/1234/<title>/job, then .../login and .../candidate on the way to the form.
  const icims = /(^|\.)icims\.com$/.test(host) && u.pathname.match(/^\/jobs\/(\d+)(?:\/|$)/i)?.[1];
  if (icims) return `icims:${host}:${icims}`;
  // Workable (#1522): the shortcode after /j/ names the job alone, on apply.workable.com/<company>/j/, the /j/ short link
  // and the old <company>.workable.com/j/.
  const workable = /(^|\.)workable\.com$/.test(host) && u.pathname.match(/\/j\/([0-9a-z]{6,})(?:\/|$)/i)?.[1];
  if (workable) return `workable:${workable.toLowerCase()}`;
  // Teamtailor (#1522): /jobs/<id>-<title> with or without the title, the form at .../applications/new.
  const teamtailor = /(^|\.)teamtailor\.com$/.test(host) && u.pathname.match(/^(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/jobs\/(\d+)(?:-[^/]*)?(?:\/applications\/new)?\/?$/i)?.[1];
  if (teamtailor) return `teamtailor:${host}:${teamtailor}`;
  // Paylocity (#1435): the posting is /Recruiting/Jobs/Details/<id> and its form /Recruiting/Jobs/Apply/<id>. The ID is
  // site-wide; the URL names no employer.
  const paylocity = /(^|\.)paylocity\.com$/.test(host) && u.pathname.match(/\/jobs\/(?:details|apply)\/(\d+)(?:\/|$)/i)?.[1];
  if (paylocity) return `paylocity:${paylocity}`;
  // Dayforce (#1671): jobs.dayforcehcm.com/[<locale>/]<tenant>/<portal>/jobs/<id>[/apply], with or without a locale, and
  // the older <pod>.dayforcehcm.com/CandidatePortal/<locale>/<tenant>/Posting/View/<id>. The tenant joins the key.
  const dayforce =
    /(^|\.)dayforcehcm\.com$/.test(host) &&
    (u.pathname.match(/\/([^/]+)\/[^/]+\/jobs\/(\d+)(?:\/apply)?\/?$/i) ??
      u.pathname.match(/^\/candidateportal\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?([^/]+)\/(?:[^/]+\/)*posting\/(?:view|apply)\/(\d+)\/?$/i));
  if (dayforce) return `dayforce:${safeDecode(dayforce[1]).toLowerCase()}:${dayforce[2]}`;
  // Oracle Recruiting Cloud (#1708): <tenant>.fa.<dc>.oraclecloud.com/hcmUI/CandidateExperience/<locale>/sites/<site>/job/<id>,
  // also linked as .../requisitions/preview/<id>, with the form at .../apply/email then .../apply/section/<n>.
  const oracle =
    /(^|\.)oraclecloud\.com$/.test(host) &&
    u.pathname.match(/^\/hcmui\/candidateexperience\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?sites\/([^/]+)\/(?:job|requisitions\/(?:preview|job))\/(\d+)(?:\/apply(?:\/.*)?)?\/?$/i);
  if (oracle) return `oracle:${host}:${safeDecode(oracle[1]).toLowerCase()}:${oracle[2]}`;
  // SmartRecruiters (#1520): /<company>/<15-digit id>, with or without the title slug after it, on jobs. or careers.
  const sr = /(^|\.)smartrecruiters\.com$/.test(host) && u.pathname.match(/^\/([^/]+)\/(\d{10,})(?:-[^/]*)?\/?$/);
  if (sr) return `smartrecruiters:${safeDecode(sr[1]).toLowerCase()}:${sr[2]}`;
  // Taleo (#1497): the posting is /careersection/<section>/jobdetail.ftl?job=<id> and its form jobapply.ftl?job=<id>.
  const taleo = /(^|\.)taleo\.net$/.test(host) && /\/job(detail|apply)\.ftl$/i.test(u.pathname) && u.searchParams.get("job");
  if (taleo) return `taleo:${host}:${taleo.toLowerCase()}`;
  // Taleo Business Edition (#1842): <pod>.tbe.taleo.net/<pod>/ats/careers/v2/viewRequisition?org=<employer>&rid=<id>, and its
  // form applyRequisition with the same query. A pod serves many employers, so org joins the key.
  const tbe = /(^|\.)taleo\.net$/.test(host) && /\/(view|apply)requisition$/i.test(u.pathname) && u.searchParams.get("rid");
  if (tbe) return `taleo:${host}:${(u.searchParams.get("org") ?? "").toLowerCase()}:${tbe.toLowerCase()}`;
  // Indeed (#1578): one job is viewjob?jk=<id> with any mix of from=, vjs=, tk= after it, or ?vjk=<id> on a search page.
  const indeed = /(^|\.)indeed\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) && (u.searchParams.get("jk") ?? u.searchParams.get("vjk"))?.match(/^[0-9a-f]{16}$/i)?.[0];
  if (indeed) return `indeed:${indeed.toLowerCase()}`;
  // LinkedIn (#1578): /jobs/view/<id> and /jobs/view/<title>-at-<company>-<id> are the same posting. So is the job open
  // beside a search or a collection, /jobs/search/?currentJobId=<id> (#1583). Job alert emails link /comm/jobs/view/<id> (#1672), and Easy Apply adds /apply/ (#1694).
  const linkedin =
    /(^|\.)linkedin\.com$/.test(host) && (u.pathname.match(/^(?:\/comm)?\/jobs\/view\/(?:[^/]*-)?(\d{6,})(?:\/apply)?\/?$/i)?.[1] ?? u.searchParams.get("currentJobId")?.match(/^\d{6,}$/)?.[0]);
  if (linkedin) return `linkedin:${linkedin}`;
  // Glassdoor (#1605): partner/jobListing.htm?jobListingId=<id>, and ?jl=<id> on a listing page or beside a search. The
  // path alone is the same for every job, so without the ID all of them would be one job.
  const glassdoor =
    /(^|\.)glassdoor\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) && (u.searchParams.get("jobListingId") ?? u.searchParams.get("jl"))?.match(/^\d{6,}$/)?.[0];
  if (glassdoor) return `glassdoor:${glassdoor}`;
  // Wellfound (#1673): one job is /jobs/<id>-<title> and, from the company page, /company/<co>/jobs/<id>-<title>. Old angel.co
  // links of both forms redirect there.
  const wellfound = /(^|\.)(wellfound\.com|angel\.co)$/.test(host) && u.pathname.match(/^(?:\/company\/[^/]+)?\/jobs\/(\d+)(?:-[^/]*)?\/?$/i)?.[1];
  if (wellfound) return `wellfound:${wellfound}`;
  // Dice (#1868): the posting is /job-detail/<uuid> and its form /job-applications/<uuid>/wizard. The UUID names the job.
  const dice = /(^|\.)dice\.com$/.test(host) && u.pathname.match(new RegExp(`^/(?:job-detail|job-applications)/(${UUID.source})(?:/|$)`, "i"))?.[1];
  if (dice) return `dice:${dice.toLowerCase()}`;
  // A SuccessFactors career site on the employer's own domain (#1869): the posting is /job/<city>-<title>-<zip>/<id>/ and
  // its form /talentcommunity/apply/<id>/. The host and the long number name the job. Built In's /job/<slug>/<id> keys the same way.
  const sfSite = u.pathname.match(/^\/(?:job\/[^/]+|talentcommunity\/apply)\/(\d{6,})\/?$/i)?.[1];
  if (sfSite) return `jobid:${host.replace(/^www\./, "")}:${sfSite}`;
  // SuccessFactors on its own host (#2778): the job link is /sfcareer/jobreqcareer?jobId=<id>&company=<co> and the form
  // /career?career_job_req_id=<id>&company=<co>. One host serves many employers, so the company joins the key.
  const sfParam = (name: string) => [...u.searchParams].find(([k]) => k.toLowerCase().replace(/[_-]/g, "") === name)?.[1];
  const sfId = /(^|\.)successfactors\.(com|eu)$/.test(host) && (sfParam("careerjobreqid") ?? sfParam("jobid"))?.match(/^\d+$/)?.[0];
  if (sfId) return `successfactors:${host}:${(sfParam("company") ?? "").toLowerCase()}:${sfId}`;
  // Avature (#1880): <company>.avature.net/[<locale>/]careers/JobDetail/<Title-Slug>/<id>, or JobDetail?jobId=<id>, and the form
  // starts at /careers/ApplicationMethods?jobId=<id>. The host names the employer; the ID names the job.
  const avature =
    /(^|\.)avature\.net$/.test(host) &&
    (u.pathname.match(/^(?:\/[a-z]{2}(?:[-_][a-z]{2})?)?\/careers\/jobdetail\/(?:[^/]+\/)?(\d+)\/?$/i)?.[1] ??
      (/^(?:\/[a-z]{2}(?:[-_][a-z]{2})?)?\/careers\/(?:jobdetail|applicationmethods)\/?$/i.test(u.pathname) ? u.searchParams.get("jobId")?.match(/^\d+$/)?.[0] : undefined));
  if (avature) return `avature:${host}:${avature}`;
  // JazzHR (#1870): one job is <company>.applytojob.com/apply/<code>/<Title-Slug> and also /apply/<code>. The code names it.
  // It is also linked as /apply/jobs/details/<code> (#3013).
  const jazz = /(^|\.)applytojob\.com$/.test(host) && u.pathname.match(/^\/apply\/(?:jobs\/details\/)?([0-9a-z]{6,})(?:\/[^/]*)?\/?$/i)?.[1];
  if (jazz) return `jazzhr:${host}:${jazz.toLowerCase()}`;
  // Personio (#3013): a company's board answers at <company>.jobs.personio.de and .com alike, /job/<id> on both. The
  // company and the ID name the job, whichever domain the link used.
  const personio = host.match(/^([^.]+)\.jobs\.personio\.(?:de|com)$/)?.[1];
  const personioJob = personio && u.pathname.match(/^\/job\/(\d+)(?:\/apply)?\/?$/i)?.[1];
  if (personioJob) return `personio:${personio}:${personioJob}`;
  // Jobvite (#2848): jobs.jobvite.com/<company>/job/<code> and /careers/<company>/job/<code>, the form at .../apply, and the
  // old app.jobvite.com/CompanyJobs/Careers.aspx?c=<company code>&j=<code>. The code names the job on its own.
  const jobvite =
    /(^|\.)jobvite\.com$/.test(host) &&
    (u.pathname.match(/^\/(?:careers\/)?[^/]+\/job\/([0-9a-z]{6,})(?:\/apply)?\/?$/i)?.[1] ?? [...u.searchParams].find(([k]) => k.toLowerCase() === "j")?.[1].match(/^[0-9a-z]{6,}$/i)?.[0]);
  if (jobvite) return `jobvite:${jobvite.toLowerCase()}`;
  // Brassring (#2849): a job is ?partnerid=<employer>&jobid=<id> on HomeWithPreLoad, or opened in the hash on the search page,
  // Home?partnerid=<employer>&siteid=<site>#jobDetails=<id>_<site>. Without the hash every job there was one key.
  const brParam = (name: string) => [...u.searchParams].find(([k]) => k.toLowerCase() === name)?.[1];
  const brJob = /(^|\.)brassring\.com$/.test(host) && (brParam("jobid")?.match(/^\d+$/)?.[0] ?? u.hash.match(/^#jobdetails=(\d+)(?:_\d+)?$/i)?.[1]);
  if (brJob) return `brassring:${(brParam("partnerid") ?? "").toLowerCase()}:${brJob}`;
  // BambooHR (#1903): <company>.bamboohr.com/careers/<id>[/apply], and the old /jobs/view.php?id=<id> that redirects there.
  const bamboo =
    /(^|\.)bamboohr\.com$/.test(host) &&
    (u.pathname.match(/^\/careers\/(\d+)(?:\/apply)?\/?$/i)?.[1] ?? (/^\/jobs\/view\.php$/i.test(u.pathname) ? u.searchParams.get("id")?.match(/^\d+$/)?.[0] : undefined));
  if (bamboo) return `bamboohr:${host}:${bamboo}`;
  // AppliTrack (#2439): a district's posting is <district>/onlineapp/default.aspx?AppliTrackJobId=<id> and its form
  // _application.aspx?posJobCodes=<id>. The path names the district; only the query names the job, so it joins the key.
  const appliParam = (name: string) => [...u.searchParams].find(([k]) => k.toLowerCase() === name)?.[1].match(/^\d+$/)?.[0];
  const appli =
    /(^|\.)applitrack\.com$/.test(host) && /\/onlineapp\/(?:default|_application)\.aspx$/i.test(u.pathname) && (appliParam("applitrackjobid") ?? appliParam("posjobcodes"));
  if (appli) return `applitrack:${host.replace(/^www\./, "")}${u.pathname.replace(/\/onlineapp\/.*$/i, "").toLowerCase()}:${appli}`;
  // Recruitee's form is at /o/<job>/c/new and Teamtailor's at /jobs/<id>-<title>/applications/new: apply steps too (#1200).
  // Teamtailor on its own host is keyed by ID above; a company's own domain still comes here.
  // UltiPro's posting is .../JobBoard/<board>/OpportunityDetail?opportunityId=<id> and its form OpportunityApply (#1497).
  const step = /(^|\.)ultipro\.com$/.test(host) ? /\/(opportunitydetail|opportunityapply)\/?$/i : /\/(apply|application|c\/new|applications\/new)\/?$/i;
  const path = u.pathname.replace(step, "").replace(/\/+$/, "");
  return `url:${host.replace(/^www\./, "")}${path.toLowerCase()}${idQuery(u.searchParams, host)}${hashRoute(u)}`;
}

/**
 * The fragment when the page routes by it (careers.acme.com/#/jobs/101, #!/job/202), so each job there keeps a key of its
 * own (#841). The apply step at the end goes, like in the path. A plain anchor like #apply names no job and drops. A query
 * inside the hash keeps only its job ID params, so "#/jobs/101?utm_source=linkedin" is the same job as "#/jobs/101" (#1375).
 */
export function hashRoute(u: URL) {
  if (!/^#!?\//.test(u.hash)) return "";
  const q = u.hash.indexOf("?");
  const route = q < 0 ? u.hash : u.hash.slice(0, q);
  const query = q < 0 ? "" : u.hash.slice(q + 1);
  return route.replace(/\/(apply|application)\/?$/i, "").replace(/\/+$/, "").toLowerCase() + idQuery(new URLSearchParams(query));
}

// Query params that name the job itself (indeed.com/viewjob?jk=..., careers pages with ?jobId=, UltiPro ?opportunityId=,
// SuccessFactors ?career_job_req_id= (#840), Phenom's apply page ?jobSeqNo= (#1584), ?jobRequisitionId= (#1605)). Tracking params stay out (#508).
// Careers sites also name the job ?jobCode=, ?jobNumber=, ?vacancyId=, ?jobOpeningId=, ?jobAdId=, ?requisition=, ?reqNumber=,
// ?jobPostingId=, ?jobPositionId= or ?jobOrderId=; without them every job there was one key (#2847). Not "ref" or "code": tracking.
const ID_PARAM =
  /^(v?jk|id|jid|job|jobs?id|jobreqid|careerjobreqid|req|reqid|requisitionid|jobrequisitionid|postingid|openingid|opportunityid|positionid|currentjobid|pid|jobseqno|jobcode|jobnumber|jobno|vacancy|vacancyid|jobopeningid|jobadid|requisition|requisitionnumber|reqnumber|reqno|jobpostingid|jobpositionid|joborderid)$/;
// Params that name the employer on a host many employers share: SuccessFactors ?company=, Brassring ?partnerid= (#895),
// Paycom ?clientkey= (#2515). Req IDs there are small per-employer numbers, so they join the key whenever a job ID does.
const TENANT_PARAM = /^(company|partnerid|clientkey)$/;
// ADP Workforce Now names the employer in ?cid= (#2515). Elsewhere "cid" is often a tracking or campaign ID, so only on ADP.
const ADP_TENANT = /^(company|partnerid|clientkey|cid)$/;

function idQuery(params: URLSearchParams, host = "") {
  const pick = (re: RegExp) =>
    [...params].filter(([k, v]) => v && re.test(k.toLowerCase().replace(/[_-]/g, ""))).map(([k, v]) => `${k.toLowerCase().replace(/[_-]/g, "")}=${v.toLowerCase()}`);
  const ids = pick(ID_PARAM);
  if (!ids.length) return "";
  return `?${[...ids, ...pick(/(^|\.)adp\.com$/.test(host) ? ADP_TENANT : TENANT_PARAM)].sort().join("&")}`;
}

/**
 * A Phenom apply page, careers.acme.com/us/en/apply?jobSeqNo=ACMEUSR12345EXTERNALENUS, is the job at
 * careers.acme.com/us/en/job/R-12345/<title> on the same host (#2774): the code holds the job ID whole, with a site prefix
 * and a locale or EXTERNAL suffix around it. Letters and digits only, so "R-12345" is "R12345", and no digit may sit right
 * before or after it, so "R12345" is never the code for "R123456".
 */
function phenomSame(page: string, app: string): boolean {
  const parse = (raw: string) => {
    try {
      return new URL(raw);
    } catch {
      return null;
    }
  };
  const p = parse(page), a = parse(app);
  if (!p || !a || p.hostname.toLowerCase().replace(/^www\./, "") !== a.hostname.toLowerCase().replace(/^www\./, "")) return false;
  const seq = [...p.searchParams].find(([k]) => k.toLowerCase() === "jobseqno")?.[1]?.toLowerCase();
  const id = safeDecode(a.pathname.match(/\/job\/([^/]+)(?:\/|$)/i)?.[1] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!seq || !/^[a-z0-9]+$/.test(seq) || !/\d/.test(id)) return false;
  return new RegExp(`(?<!\\d)${id}(?!\\d)`).test(seq);
}

/** True when any of the page's URLs (top page and frames) is the same job as any of the application's URLs. */
export function sameJob(pageUrls: string[], appUrls: (string | null | undefined)[]): boolean {
  const want = new Set(appUrls.map(jobKey).filter((k): k is string => !!k));
  return pageUrls.some((p) => {
    const k = jobKey(p);
    return (!!k && want.has(k)) || appUrls.some((a) => !!a && phenomSame(p, a));
  });
}
