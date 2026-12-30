import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { FetchError, fetchPage, pageToText } from "@/lib/ai/fetchPage";
import { hrefOf } from "@/lib/links";

/**
 * Read a link the user added (portfolio, site, writing) and keep its text so
 * searches can use it. Sites that block apps or render everything in
 * JavaScript come back thin; those are marked so the user knows.
 */
export async function readLink(materialId: string, url: string) {
  await db.update(schema.materials).set({ status: "scanning", filledNote: null }).where(eq(schema.materials.id, materialId));
  try {
    // Links are saved as typed ("sam.design/work"); read them the way the page links them (#664).
    const { html } = await fetchPage(hrefOf(url));
    const text = pageToText(html, 4000);
    // The <title> also shows up in the page text; a page with only a title isn't enough to use.
    const title = text.match(/^TITLE: (.*)$/m)?.[1] ?? "";
    const body = text.replace(/^TITLE:.*$/m, "").replace(/TEXT:\s*/, "").replace(title, "").trim();
    if (body.length < 200) throw new Error("There wasn't enough text on the page to use");
    await db
      .update(schema.materials)
      .set({ status: "done", extracted: { text }, scannedAt: new Date() })
      .where(eq(schema.materials.id, materialId));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // The status, not the message: the message can hold the host ("Blocked address for studio429.design") (#2904).
    // LinkedIn answers bots with 999.
    const status = e instanceof FetchError ? e.status : undefined;
    const note = status === 401 || status === 403 || status === 429 || status === 999
      ? "This site blocks apps from reading it"
      : /enough text/.test(msg)
        ? "Not enough text on the page to use"
        : "Couldn't open this page";
    await db.update(schema.materials).set({ status: "failed", filledNote: note, extracted: null }).where(eq(schema.materials.id, materialId));
  }
}
