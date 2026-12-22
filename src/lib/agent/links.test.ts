import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

// readLink (#2904) on an in-process Postgres with the real migrations; the page fetch is stubbed.
const pg = new PGlite();
const db = drizzle(pg, { schema });
vi.mock("@/lib/db", () => ({ db, schema }));
vi.mock("server-only", () => ({}));
const fetchPage = vi.fn();
vi.mock("@/lib/ai/fetchPage", async (orig) => ({ ...(await orig<typeof import("@/lib/ai/fetchPage")>()), fetchPage }));

const { FetchError } = await import("@/lib/ai/fetchPage");
const { readLink } = await import("./links");

const LONG = "Case studies in booking flows, research plans and design systems for travel products. ".repeat(4);
const page = (body: string) => ({ html: `<html><head><title>Sam Lee, designer</title></head><body><main><p>${body}</p></main></body></html>` });

let userId: string;
async function link(url = "sam.design/work") {
  const [m] = await db.insert(schema.materials).values({ userId, kind: "link", url }).returning();
  return m;
}
const row = async (id: string) => (await db.select().from(schema.materials).where(eq(schema.materials.id, id)))[0];

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../../drizzle") });
  [{ id: userId }] = await db.insert(schema.users).values({ email: "sam@example.com" }).returning();
});
afterAll(async () => {
  await pg.close();
});
beforeEach(() => {
  fetchPage.mockReset();
});

describe("readLink (#2904)", () => {
  it("reads the link as the page links it and keeps its text", async () => {
    fetchPage.mockResolvedValueOnce(page(LONG));
    const m = await link();
    await readLink(m.id, m.url!);
    expect(fetchPage).toHaveBeenCalledWith("https://sam.design/work");
    const r = await row(m.id);
    expect(r).toMatchObject({ status: "done", filledNote: null });
    expect(r.extracted?.text).toContain("booking flows");
    expect(r.scannedAt).not.toBeNull();
  });

  it("marks a page with only a title as not enough text", async () => {
    fetchPage.mockResolvedValueOnce(page("Hi."));
    const m = await link();
    await readLink(m.id, m.url!);
    expect(await row(m.id)).toMatchObject({ status: "failed", filledNote: "Not enough text on the page to use", extracted: null });
  });

  it.each([401, 403, 429, 999])("says the site blocks apps when it answers %i", async (status) => {
    fetchPage.mockRejectedValueOnce(new FetchError(`The page answered ${status}`, { status }));
    const m = await link();
    await readLink(m.id, m.url!);
    expect((await row(m.id)).filledNote).toBe("This site blocks apps from reading it");
  });

  it("does not blame blocking when a number in the address or message only looks like a status", async () => {
    fetchPage.mockRejectedValueOnce(new FetchError("Blocked address for studio429.design"));
    const a = await link("studio429.design");
    await readLink(a.id, a.url!);
    expect((await row(a.id)).filledNote).toBe("Couldn't open this page");

    fetchPage.mockRejectedValueOnce(new FetchError("The page answered 404", { status: 404 }));
    const b = await link("sam.design/work/4039");
    await readLink(b.id, b.url!);
    expect((await row(b.id)).filledNote).toBe("Couldn't open this page");
  });

  it("clears an earlier result when a read fails", async () => {
    const m = await link();
    await db.update(schema.materials).set({ status: "done", extracted: { text: "old" } }).where(eq(schema.materials.id, m.id));
    fetchPage.mockRejectedValueOnce(new Error("fetch failed"));
    await readLink(m.id, m.url!);
    expect(await row(m.id)).toMatchObject({ status: "failed", filledNote: "Couldn't open this page", extracted: null });
  });
});
