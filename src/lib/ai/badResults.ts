import "server-only";
import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** A find added this long after its run finished still counts as that run's (same slack as findsOfRun in quality.ts). */
const SLACK_MS = 60_000;

/** The site a failed link add was on: hostname only, never the full URL or its query string (#2790). */
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};

/** In-process link adds logged the site as their first step before #2790 stored the link on the run; the log keeps it. */
const openingHost = (log: { at: string; text: string }[] | null | undefined) =>
  (log ?? [])
    .map((l) => l.text.match(/^Opening (\S+)$/))
    .find(Boolean)?.[1] ?? null;

/**
 * The week's bad results for the AI review (#994): failed runs, failed applications, and finds the person marked
 * "Not a fit", highest score first (the model liked them most, so they are the worst misses).
 * Each carries `traceId`: the trace_id the calls went out under (#985), to look up in PostHog; when no run can be
 * named, `traceMiss` says why, and `traceNote` names the account-level run that did add it (#2790). Failed link
 * adds carry `host`: the site, never the full link. Staging traces carry the prompt and reply text; prod don't.
 */
export async function badResultsSince(since: Date, limit = 50) {
  const r = schema.runs;
  const failedRaw = await db
    .select({
      traceId: r.id,
      trigger: r.trigger,
      error: r.error,
      step: sql<string>`${r.progress}->>'step'`,
      log: sql<{ at: string; text: string }[] | null>`${r.progress}->'log'`,
      requestUrl: sql<string | null>`case when ${r.trigger} = 'url' then ${r.request}->>'url' end`,
      startedAt: r.startedAt,
    })
    .from(r)
    .where(and(eq(r.status, "failed"), gt(r.startedAt, since)))
    .orderBy(desc(r.startedAt))
    .limit(limit);
  const failedRuns = failedRaw.map(({ requestUrl, log, ...x }) => ({
    ...x,
    host: x.trigger === "url" ? (requestUrl ? hostOf(requestUrl) : openingHost(log)) : null,
  }));

  const a = schema.applications;
  const failedApps = await db
    .select({ traceId: a.id, ats: a.ats, route: a.route, error: sql<string | null>`${a.report}->>'error'`, at: a.updatedAt })
    .from(a)
    .where(and(eq(a.status, "failed"), gt(a.updatedAt, since)))
    .orderBy(desc(a.updatedAt))
    .limit(limit);

  const u = schema.userOpportunities;
  const o = schema.opportunities;
  const rejected = await db
    .select({
      userId: u.userId,
      searchId: u.searchId,
      opportunityId: u.opportunityId,
      company: o.company,
      title: o.title,
      score: u.score,
      reasonsMatch: u.reasonsMatch,
      reason: sql<string>`${u.feedback}->>'reason'`,
      addedAt: u.addedAt,
    })
    .from(u)
    .innerJoin(o, eq(o.id, u.opportunityId))
    .where(and(eq(u.addedVia, "agent"), isNotNull(u.feedback), sql`(${u.feedback}->>'at')::timestamptz > ${since.toISOString()}::timestamptz`))
    .orderBy(desc(u.score), desc(u.addedAt))
    .limit(limit);

  const searchIds = [...new Set(rejected.map((f) => f.searchId))];
  const userIds = [...new Set(rejected.map((f) => f.userId))];
  // Runs of the find's search, plus account-level ones: before runs were per search (#8) an account-level run saved
  // to the active search, so its trace is the one to open for a find no search run covers (#2790).
  const runs = searchIds.length
    ? await db
        .select({ id: r.id, userId: r.userId, searchId: r.searchId, trigger: r.trigger, startedAt: r.startedAt, finishedAt: r.finishedAt })
        .from(r)
        .where(or(inArray(r.searchId, searchIds), and(isNull(r.searchId), inArray(r.userId, userIds))))
    : [];
  // No user id goes out: the trace already carries the hashed person id.
  const notAFit = rejected.map((f) => {
    const { userId, searchId, ...item } = f;
    const ofSearch = runs.filter((x) => x.searchId === searchId);
    const hit = runOf(f.addedAt, ofSearch);
    if (hit) return { ...item, traceId: hit, traceNote: null, traceMiss: null };
    // A resume scan never saves finds, so an account-level run covering the time is the one that added it.
    const account = runOf(
      f.addedAt,
      runs.filter((x) => !x.searchId && x.userId === userId && (x.trigger === "scheduled" || x.trigger === "manual")),
    );
    if (account) return { ...item, traceId: account, traceNote: "account-level run", traceMiss: null };
    const miss = !ofSearch.length
      ? "this search has no runs"
      : ofSearch.every((x) => f.addedAt.getTime() < x.startedAt.getTime())
        ? "added before this search's first run"
        : "no run of this search covers the time it was added";
    return { ...item, traceId: null, traceNote: null, traceMiss: miss };
  });

  return { since: since.toISOString(), failedRuns, failedApps, notAFit };
}

/** The run that added a find: it started before the find and finished at most a minute before it. Null when none fits. */
export function runOf(addedAt: Date, runs: { id: string; startedAt: Date; finishedAt: Date | null }[]) {
  const t = addedAt.getTime();
  const hit = runs
    .filter((x) => x.startedAt.getTime() <= t && (!x.finishedAt || t <= x.finishedAt.getTime() + SLACK_MS))
    .sort((x, y) => y.startedAt.getTime() - x.startedAt.getTime())[0];
  return hit?.id ?? null;
}
