import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

// An in-process Postgres with the real migrations, standing in for the app database. The rate limiter runs for real on it.
const pg = new PGlite();
const db = drizzle(pg, { schema });
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db, schema }));

const m = vi.hoisted(() => ({
  track: vi.fn(async () => {}),
  addByUrl: vi.fn(async () => {}),
  discover: vi.fn(async () => {}),
  isRunning: vi.fn(async () => false),
  assertBudget: vi.fn(async () => {}),
  aiConfig: vi.fn(async () => ({ provider: "anthropic", model: "a-model" })),
  blocker: vi.fn((): { text: string; href: string } | null => null),
}));
vi.mock("@/lib/eventStore", () => ({ track: m.track }));
vi.mock("@/lib/agent/discover", () => ({ addByUrl: m.addByUrl, discover: m.discover, isRunning: m.isRunning }));
vi.mock("@/lib/ai/runs", async () => {
  class BudgetError extends Error {}
  return { BudgetError, assertBudget: m.assertBudget };
});
vi.mock("@/lib/config", () => ({ getAiConfig: m.aiConfig }));
vi.mock("@/lib/ready", () => ({ searchBlocker: m.blocker }));

const { updateFind, addFindByUrl, searchNow } = await import("./boardActions");
const { BudgetError } = await import("@/lib/ai/runs");

type User = typeof schema.users.$inferSelect;
const user = async () => (await db.insert(schema.users).values({ email: `${crypto.randomUUID()}@test.dev` }).returning())[0];
const search = async (u: User, kind = "job") => (await db.insert(schema.searches).values({ userId: u.id, name: "S", kind }).returning())[0];
async function find(u: User, s: { id: string }, fields: Partial<typeof schema.userOpportunities.$inferInsert> = {}) {
  const [o] = await db
    .insert(schema.opportunities)
    .values({ type: "job", company: "Acme", title: "Designer", sourceUrl: `https://acme.test/${crypto.randomUUID()}`, fingerprint: crypto.randomUUID() })
    .returning();
  await db.insert(schema.userOpportunities).values({ userId: u.id, searchId: s.id, opportunityId: o.id, score: 80, ...fields });
  return o;
}
const row = async (u: User, id: string) =>
  (await db.select().from(schema.userOpportunities).where(and(eq(schema.userOpportunities.userId, u.id), eq(schema.userOpportunities.opportunityId, id))))[0];
const status = (p: Promise<unknown>) => p.then(() => 0, (e: { status?: number }) => e.status ?? -1);
const limitCount = async (key: string) => (await db.select().from(schema.rateLimits).where(eq(schema.rateLimits.key, key)))[0]?.count ?? 0;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../drizzle") });
});
afterAll(async () => {
  await pg.close();
});
beforeEach(() => {
  vi.clearAllMocks();
  m.isRunning.mockResolvedValue(false);
  m.aiConfig.mockResolvedValue({ provider: "anthropic", model: "a-model" });
  m.blocker.mockReturnValue(null);
  m.assertBudget.mockResolvedValue(undefined);
});

describe("updateFind", () => {
  it("moves a find to one of its kind's stages, and marks it seen", async () => {
    const u = await user();
    const o = await find(u, await search(u));
    await updateFind(u.id, o.id, { stage: "Applied" });
    const r = await row(u, o.id);
    expect(r.stage).toBe("Applied");
    expect(r.archived).toBe(false);
    expect(r.seenAt).not.toBeNull();
    expect(m.track).toHaveBeenCalledWith(u.id, "stage_change", o.id, { stage: "Applied" });
  });

  it("refuses a stage the kind doesn't have", async () => {
    const u = await user();
    const o = await find(u, await search(u));
    expect(await status(updateFind(u.id, o.id, { stage: "Bogus" }))).toBe(400);
    expect((await row(u, o.id)).stage).not.toBe("Bogus");
  });

  it("archives a find moved to an ended stage (#180)", async () => {
    const u = await user();
    const o = await find(u, await search(u));
    await updateFind(u.id, o.id, { stage: "Nope" });
    expect((await row(u, o.id)).archived).toBe(true);
  });

  it("makes a find the link check closed the person's own once they move it (#2100)", async () => {
    const u = await user();
    const o = await find(u, await search(u), { stage: "Closed", archived: true, closedFrom: "Not applied" });
    await updateFind(u.id, o.id, { stage: "Applied" });
    expect((await row(u, o.id)).closedFrom).toBeNull();
  });

  it("keeps closedFrom when the stage stays Closed", async () => {
    const u = await user();
    const o = await find(u, await search(u), { stage: "Closed", archived: true, closedFrom: "Not applied" });
    await updateFind(u.id, o.id, { stage: "Closed" });
    expect((await row(u, o.id)).closedFrom).toBe("Not applied");
  });

  it("saves a Not a fit reason, and clears it with null", async () => {
    const u = await user();
    const o = await find(u, await search(u));
    await updateFind(u.id, o.id, { feedback: "Too junior" });
    expect((await row(u, o.id)).feedback).toMatchObject({ reason: "Too junior" });
    expect(m.track).toHaveBeenCalledWith(u.id, "not_a_fit", o.id, { reason: "Too junior" });
    await updateFind(u.id, o.id, { feedback: null });
    expect((await row(u, o.id)).feedback).toBeNull();
  });

  it("tracks a pin either way", async () => {
    const u = await user();
    const o = await find(u, await search(u));
    await updateFind(u.id, o.id, { pinned: true });
    await updateFind(u.id, o.id, { pinned: false });
    expect(m.track).toHaveBeenCalledWith(u.id, "pin", o.id, { on: true });
    expect(m.track).toHaveBeenCalledWith(u.id, "pin", o.id, { on: false });
  });

  it("is 404 for someone else's find, and changes nothing there", async () => {
    const u = await user();
    const other = await user();
    const o = await find(u, await search(u));
    expect(await status(updateFind(other.id, o.id, { pinned: true }))).toBe(404);
    expect((await row(u, o.id)).pinned).toBe(false);
  });

  it("only touches the board it names when the posting sits on two (#8)", async () => {
    const u = await user();
    const a = await search(u);
    const b = await search(u);
    const o = await find(u, a);
    await db.insert(schema.userOpportunities).values({ userId: u.id, searchId: b.id, opportunityId: o.id, score: 70 });
    await updateFind(u.id, o.id, { searchId: b.id, pinned: true });
    const rows = await db.select().from(schema.userOpportunities).where(eq(schema.userOpportunities.opportunityId, o.id));
    expect(Object.fromEntries(rows.map((r) => [r.searchId, r.pinned]))).toEqual({ [a.id]: false, [b.id]: true });
  });
});

describe("addFindByUrl", () => {
  const URL = "https://acme.test/jobs/1";

  it("starts the add on the active search", async () => {
    const u = await user();
    const s = await search(u);
    await addFindByUrl(u.id, URL);
    expect(m.addByUrl).toHaveBeenCalledWith(s.id, URL);
    expect(m.track).toHaveBeenCalledWith(u.id, "find_added");
    expect(await limitCount(`add-url:${u.id}`)).toBe(1);
  });

  it("needs a search", async () => {
    const u = await user();
    expect(await status(addFindByUrl(u.id, URL))).toBe(409);
  });

  it("is off for a kind with no discovery", async () => {
    const u = await user();
    await search(u, "rfp");
    expect(await status(addFindByUrl(u.id, URL))).toBe(400);
  });

  it("needs a model unless the agent runs it", async () => {
    const u = await user();
    await search(u);
    m.aiConfig.mockResolvedValue({ provider: "anthropic", model: "" });
    expect(await status(addFindByUrl(u.id, URL))).toBe(503);
    m.aiConfig.mockResolvedValue({ provider: "agent", model: "" });
    expect(await status(addFindByUrl(u.id, URL))).toBe(0);
  });

  it("waits while a search or another add runs", async () => {
    const u = await user();
    await search(u);
    m.isRunning.mockResolvedValue(true);
    expect(await status(addFindByUrl(u.id, URL))).toBe(409);
    expect(m.addByUrl).not.toHaveBeenCalled();
  });

  it("does not use one of the day's links on an add it refuses (#2885)", async () => {
    const u = await user();
    await search(u);
    m.isRunning.mockResolvedValue(true);
    for (let i = 0; i < 25; i++) expect(await status(addFindByUrl(u.id, URL))).toBe(409);
    expect(await limitCount(`add-url:${u.id}`)).toBe(0);
    m.isRunning.mockResolvedValue(false);
    expect(await status(addFindByUrl(u.id, URL))).toBe(0);
    expect(m.addByUrl).toHaveBeenCalledTimes(1);
  });

  it("stops at 20 links a day", async () => {
    const u = await user();
    await search(u);
    for (let i = 0; i < 20; i++) await addFindByUrl(u.id, URL);
    expect(await status(addFindByUrl(u.id, URL))).toBe(429);
    expect(m.addByUrl).toHaveBeenCalledTimes(20);
  });

  it("keeps a failed add off the request: it runs in the background", async () => {
    const u = await user();
    await search(u);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    m.addByUrl.mockRejectedValueOnce(new Error("boom"));
    await addFindByUrl(u.id, URL);
    await new Promise((r) => setTimeout(r, 0));
    expect(error).toHaveBeenCalledWith("addByUrl", expect.any(Error));
    m.addByUrl.mockRejectedValueOnce(new BudgetError("over"));
    error.mockClear();
    await addFindByUrl(u.id, URL);
    await new Promise((r) => setTimeout(r, 0));
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("searchNow", () => {
  it("runs the active search", async () => {
    const u = await user();
    const s = await search(u);
    await searchNow(u.id);
    expect(m.discover).toHaveBeenCalledWith(s.id, "manual");
    expect(m.track).toHaveBeenCalledWith(u.id, "search_run", "manual");
  });

  it("refuses while one runs, without a search, or while the profile isn't ready, and none of those count", async () => {
    const u = await user();
    expect(await status(searchNow(u.id))).toBe(409);
    await search(u);
    m.blocker.mockReturnValue({ text: "Add your resume to search", href: "/profile/materials" });
    await expect(searchNow(u.id)).rejects.toMatchObject({ status: 409, message: "Add your resume to search." });
    m.blocker.mockReturnValue(null);
    m.isRunning.mockResolvedValue(true);
    expect(await status(searchNow(u.id))).toBe(409);
    expect(await limitCount(`run-now:${u.id}`)).toBe(0);
    expect(m.discover).not.toHaveBeenCalled();
  });

  it("turns a spent budget into a 429 with its message", async () => {
    const u = await user();
    await search(u);
    m.assertBudget.mockRejectedValueOnce(new BudgetError("Monthly AI budget reached."));
    await expect(searchNow(u.id)).rejects.toMatchObject({ status: 429, message: "Monthly AI budget reached." });
    expect(await limitCount(`run-now:${u.id}`)).toBe(0);
  });

  it("needs a model unless the agent runs it", async () => {
    const u = await user();
    await search(u);
    m.aiConfig.mockResolvedValue({ provider: "anthropic", model: "" });
    expect(await status(searchNow(u.id))).toBe(503);
  });

  it("allows 3 on-demand searches a day", async () => {
    const u = await user();
    await search(u);
    for (let i = 0; i < 3; i++) await searchNow(u.id);
    expect(await status(searchNow(u.id))).toBe(429);
    expect(m.discover).toHaveBeenCalledTimes(3);
  });
});
