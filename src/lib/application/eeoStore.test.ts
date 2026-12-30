import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

const pg = new PGlite();
const db = drizzle(pg, { schema });
vi.mock("@/lib/db", () => ({ db, schema }));

const { loadEeo, saveEeo } = await import("./eeoStore");
const { encrypt } = await import("@/lib/secrets");

const SECRET = "s".repeat(32);
let me = "";
let other = "";
let noRow = "";

beforeAll(async () => {
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../../drizzle") });
  const [a, b, c] = await db.insert(schema.users).values([{ email: "a@example.com" }, { email: "b@example.com" }, { email: "c@example.com" }]).returning();
  me = a.id;
  other = b.id;
  noRow = c.id;
  await db.insert(schema.profiles).values([{ userId: me }, { userId: other }]);
});
afterAll(async () => {
  await pg.close();
});
beforeEach(async () => {
  vi.stubEnv("APP_SECRET", SECRET);
  vi.stubEnv("APP_SECRET_PREVIOUS", "");
  await db.update(schema.profiles).set({ eeo: null, eeoConsent: false });
});

const stored = async (userId: string) => (await db.select({ eeo: schema.profiles.eeo, consent: schema.profiles.eeoConsent }).from(schema.profiles).where(eq(schema.profiles.userId, userId)))[0];
const answers = { answers: { gender: "Woman", veteran: "I am not a protected veteran" }, exact: { "Are you a veteran?": "No" } };

describe("eeoStore (#2832)", () => {
  it("is empty with consent off when the person has no profile row", async () => {
    expect(await loadEeo(noRow)).toEqual({ consent: false, profile: { answers: {}, exact: {} } });
  });

  it("is empty with consent off before anything is saved", async () => {
    expect(await loadEeo(me)).toEqual({ consent: false, profile: { answers: {}, exact: {} } });
  });

  it("reads back what was saved, and stores it encrypted", async () => {
    await saveEeo(me, { profile: answers, consent: true });
    expect(await loadEeo(me)).toEqual({ consent: true, profile: answers });
    const row = await stored(me);
    expect(row.eeo).toMatch(/^v1:/);
    expect(row.eeo).not.toContain("Woman");
    expect(row.eeo).not.toContain("veteran");
  });

  it("fills in a part missing from an older saved profile", async () => {
    await db.update(schema.profiles).set({ eeo: encrypt(JSON.stringify({ answers: { gender: "Man" } })) }).where(eq(schema.profiles.userId, me));
    expect((await loadEeo(me)).profile).toEqual({ answers: { gender: "Man" }, exact: {} });
  });

  it("changes consent without touching the answers, and the answers without touching consent", async () => {
    await saveEeo(me, { profile: answers, consent: true });
    await saveEeo(me, { consent: false });
    expect(await loadEeo(me)).toEqual({ consent: false, profile: answers });
    await saveEeo(me, { consent: true });
    await saveEeo(me, { profile: { answers: { gender: "Non-binary" }, exact: {} } });
    expect(await loadEeo(me)).toEqual({ consent: true, profile: { answers: { gender: "Non-binary" }, exact: {} } });
  });

  it("clears the answers when the profile is null", async () => {
    await saveEeo(me, { profile: answers, consent: true });
    await saveEeo(me, { profile: null });
    expect((await stored(me)).eeo).toBeNull();
    expect(await loadEeo(me)).toEqual({ consent: true, profile: { answers: {}, exact: {} } });
  });

  it("writes nothing for an empty patch", async () => {
    await saveEeo(me, { profile: answers, consent: true });
    const before = await stored(me);
    await saveEeo(me, {});
    expect(await stored(me)).toEqual(before);
  });

  it("treats answers saved under another key as gone, keeps consent, and does not throw", async () => {
    vi.stubEnv("APP_SECRET", "o".repeat(32));
    await saveEeo(me, { profile: answers, consent: true });
    vi.stubEnv("APP_SECRET", SECRET);
    expect(await loadEeo(me)).toEqual({ consent: true, profile: { answers: {}, exact: {} } });
  });

  it("still reads answers saved under the previous key during a rotation", async () => {
    vi.stubEnv("APP_SECRET", "o".repeat(32));
    await saveEeo(me, { profile: answers });
    vi.stubEnv("APP_SECRET", SECRET);
    vi.stubEnv("APP_SECRET_PREVIOUS", "o".repeat(32));
    expect((await loadEeo(me)).profile).toEqual(answers);
  });

  it("leaves another person's answers alone", async () => {
    await saveEeo(other, { profile: { answers: { gender: "Man" }, exact: {} }, consent: true });
    await saveEeo(me, { profile: answers, consent: false });
    await saveEeo(me, { profile: null });
    expect(await loadEeo(other)).toEqual({ consent: true, profile: { answers: { gender: "Man" }, exact: {} } });
  });
});
