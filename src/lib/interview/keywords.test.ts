import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeywordRow } from "@/lib/application/evidence";
import * as schema from "@/lib/db/schema";

// An in-process Postgres with the real migrations, standing in for the app database.
const pg = new PGlite();
const db = drizzle(pg, { schema });
vi.mock("@/lib/db", () => ({ db, schema }));

const { backKeywords, keywordsBacked, missingTerms, termsOf } = await import("./keywords");

const row = (term: string, v: Partial<KeywordRow> = {}): KeywordRow => ({ term, support: null, mine: false, removed: false, used: false, ...v });

describe("missingTerms", () => {
  it("gives the keywords not removed and not backed, in their order", () => {
    const rows = [row("SQL"), row("Kronos", { removed: true }), row("Forklift", { support: { line: "Ran the forklift team", from: "resume" } }), row("Lean")];
    expect(missingTerms(rows, [])).toEqual(["SQL", "Lean"]);
  });

  it("puts starred keywords first, in the starred order", () => {
    const rows = [row("SQL"), row("Lean"), row("Six Sigma"), row("WMS")];
    expect(missingTerms(rows, ["WMS", "Lean"])).toEqual(["WMS", "Lean", "SQL", "Six Sigma"]);
  });

  it("matches a star to its keyword whatever the case and spaces, with no duplicate", () => {
    const rows = [row("SQL"), row("Six Sigma")];
    expect(missingTerms(rows, [" six sigma "])).toEqual([" six sigma ", "SQL"]);
  });

  it("drops a star for a keyword that is removed, backed or not in the list", () => {
    const rows = [row("SQL"), row("Kronos", { removed: true }), row("Forklift", { support: { line: "x", from: "notes" } })];
    expect(missingTerms(rows, ["Kronos", "Forklift", "SAP"])).toEqual(["SQL"]);
  });

  it("is empty when nothing is missing", () => {
    expect(missingTerms([], ["SQL"])).toEqual([]);
    expect(missingTerms([row("SQL", { removed: true })], [])).toEqual([]);
  });
});

describe("termsOf", () => {
  it("gives the keywords a topic is named after", () => {
    expect(termsOf("SQL and Lean", ["SQL", "Lean", "Kronos"])).toEqual(["SQL", "Lean"]);
  });

  it("ignores case, punctuation and filler words", () => {
    expect(termsOf("Experience with the Six-Sigma program", ["six sigma", "SAP"])).toEqual(["six sigma"]);
    expect(termsOf("P&L ownership", ["P and L"])).toEqual(["P and L"]);
  });

  it("is empty for a topic that names none of them", () => {
    expect(termsOf("Your last role", ["SQL", "Lean"])).toEqual([]);
  });
});

describe("keywordsBacked", () => {
  it("backs a keyword the model names and the question asked about", () => {
    expect(keywordsBacked(["Kronos"], ["Kronos"], "Kronos", "I set up the schedules for 40 people.")).toEqual(["Kronos"]);
  });

  it("backs a keyword the model names and the answer itself says", () => {
    expect(keywordsBacked(["SAP"], ["SAP"], "Your warehouse work", "I pulled the counts from SAP every morning.")).toEqual(["SAP"]);
  });

  it("does not back a keyword the model lists that neither the question nor the answer has (#1662)", () => {
    const said = "I kept the sorter running and raised uptime from 91% to 98%.";
    expect(keywordsBacked(["SAP", "Kronos", "sorter"], ["SAP", "Kronos", "sorter"], "Your warehouse work", said)).toEqual(["sorter"]);
  });

  it("does not back a keyword the model leaves out, even when the answer says it", () => {
    expect(keywordsBacked(["SAP"], [], "SAP", "I used SAP daily.")).toEqual([]);
  });

  it("matches the model's names whatever the case and punctuation", () => {
    expect(keywordsBacked(["Six Sigma"], ["six-sigma"], "Your process work", "I ran a Six Sigma project on returns.")).toEqual(["Six Sigma"]);
  });

  it("matches the answer on whole words only", () => {
    expect(keywordsBacked(["SAP"], ["SAP"], "Your warehouse work", "We kept the sapling nursery stocked.")).toEqual([]);
  });

  it("backs only keywords in focus", () => {
    expect(keywordsBacked(["SQL"], ["SQL", "Lean"], "SQL and Lean", "Wrote SQL reports and ran Lean events.")).toEqual(["SQL"]);
  });
});

describe("backKeywords", () => {
  let me: string;
  const notes = async () => (await db.select({ n: schema.profiles.skillNotes }).from(schema.profiles).where(eq(schema.profiles.userId, me)))[0]?.n;

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../../drizzle") });
  });
  afterAll(async () => {
    await pg.close();
  });
  beforeEach(async () => {
    await db.delete(schema.users);
    [{ id: me }] = await db.insert(schema.users).values({ email: "me@example.com" }).returning();
  });

  it("gives each keyword the facts as one note, each fact ending with a stop (#1662)", async () => {
    await backKeywords(me, ["sorter", "Uptime"], ["Kept the sorter running", "Raised sorter uptime from 91% to 98%"]);
    const n = await notes();
    expect(n?.map((x) => [x.skill, x.story])).toEqual([
      ["sorter", "Kept the sorter running. Raised sorter uptime from 91% to 98%"],
      ["Uptime", "Kept the sorter running. Raised sorter uptime from 91% to 98%"],
    ]);
  });

  it("adds no second stop to a fact that already ends in one", async () => {
    await backKeywords(me, ["SQL"], ["Wrote the weekly reports!", "Cut report time in half; nobody asked twice", "Trained 3 people."]);
    expect((await notes())?.[0].story).toBe("Wrote the weekly reports! Cut report time in half; nobody asked twice. Trained 3 people.");
  });

  it("replaces an older note for the same keyword and keeps the others", async () => {
    await db.insert(schema.profiles).values({
      userId: me,
      skillNotes: [
        { skill: "sql", story: "Old story", updatedAt: "2026-01-01T00:00:00.000Z" },
        { skill: "Lean", story: "Ran Lean events", updatedAt: "2026-01-01T00:00:00.000Z" },
      ],
    });
    await backKeywords(me, ["SQL"], ["Wrote the weekly reports"]);
    expect((await notes())?.map((x) => [x.skill, x.story])).toEqual([
      ["Lean", "Ran Lean events"],
      ["SQL", "Wrote the weekly reports"],
    ]);
  });

  it("cuts a note at 1500 characters", async () => {
    await backKeywords(me, ["SQL"], ["a".repeat(1000), "b".repeat(1000)]);
    expect((await notes())?.[0].story).toHaveLength(1500);
  });

  it("writes nothing with no keywords or no facts", async () => {
    await backKeywords(me, [], ["Wrote the weekly reports"]);
    await backKeywords(me, ["SQL"], []);
    expect(await notes()).toBeUndefined();
  });
});
