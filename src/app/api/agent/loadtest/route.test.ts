import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

// An in-process Postgres with the real migrations, standing in for the app database.
const pg = new PGlite();
const db = drizzle(pg, { schema });
vi.mock("@/lib/db", () => ({ db, schema }));
const TOKEN = "e".repeat(40);
vi.hoisted(() => {
  process.env.AGENT_TOKEN = "t".repeat(40);
  process.env.AGENT_ERRORS_TOKEN = "e".repeat(40);
});
let auth = `Bearer ${TOKEN}`;
vi.mock("next/headers", () => ({ headers: async () => new Headers({ authorization: auth }) }));
// A pass runs real searches; the route only starts it, so the test only checks that it was started.
const pass = vi.hoisted(() => vi.fn(async () => ({ started: true, pending: 0, ran: 0, failed: 0, stopped: false })));
vi.mock("@/lib/loadtest", async (orig) => ({ ...(await orig<typeof import("@/lib/loadtest")>()), runLoadTestPass: pass }));

const { GET, POST } = await import("./route");
const { LOADTEST_COUNT } = await import("@/lib/loadtest");
const url = "https://lookout.test/api/agent/loadtest";
const get = () => GET(new Request(url), {});
const post = (b: unknown) => POST(new Request(url, { method: "POST", body: typeof b === "string" ? b : JSON.stringify(b) }), {});
const users = async () => (await db.select().from(schema.users)).length;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../../../../drizzle") });
});
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  auth = `Bearer ${TOKEN}`;
  process.env.AGENT_ERRORS_TOKEN = TOKEN;
  pass.mockClear();
  await db.delete(schema.users);
});

describe("/api/agent/loadtest (#989)", () => {
  it("is a 404 for GET and POST when AGENT_ERRORS_TOKEN is unset, as on prod, and seeds nothing", async () => {
    delete process.env.AGENT_ERRORS_TOKEN;
    expect((await get()).status).toBe(404);
    expect((await post({ action: "seed", count: 2 })).status).toBe(404);
    expect((await post({ action: "kick" })).status).toBe(404);
    expect(await users()).toBe(0);
    expect(pass).not.toHaveBeenCalled();
  });

  it("refuses a wrong token and the general agent token", async () => {
    for (const t of [`${TOKEN.slice(1)}x`, "t".repeat(40), ""]) {
      auth = `Bearer ${t}`;
      expect((await get()).status).toBe(401);
      expect((await post({ action: "seed", count: 2 })).status).toBe(401);
    }
    expect(await users()).toBe(0);
  });

  it("seeds the default count or the one asked for, reads the totals, and clears", async () => {
    expect(await (await post({ action: "seed" })).json()).toEqual({ seeded: LOADTEST_COUNT });
    expect(await users()).toBe(LOADTEST_COUNT);
    expect(await (await post({ action: "seed", count: 3 })).json()).toEqual({ seeded: 3 });
    expect(await users()).toBe(3);

    const status = await get();
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ seededUsers: 3 });

    expect(await (await post({ action: "clear" })).json()).toEqual({ cleared: 3 });
    expect(await users()).toBe(0);
  });

  it("gives 400 and seeds nothing for a bad count, an unknown action or bad JSON", async () => {
    for (const b of [{ action: "seed", count: 0 }, { action: "seed", count: 201 }, { action: "seed", count: 2.5 }, { action: "seed", count: "5" }, { action: "wipe" }, {}, "{"]) {
      expect((await post(b)).status).toBe(400);
    }
    expect(await users()).toBe(0);
    expect(pass).not.toHaveBeenCalled();
  });

  it("accepts the largest count, 200", async () => {
    expect(await (await post({ action: "seed", count: 200 })).json()).toEqual({ seeded: 200 });
  });

  it("kick starts one background pass and answers at once", async () => {
    const res = await post({ action: "kick" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ started: true });
    expect(pass).toHaveBeenCalledTimes(1);
  });
});
