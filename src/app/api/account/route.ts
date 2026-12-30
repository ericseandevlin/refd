import { eq } from "drizzle-orm";
import { z } from "zod";
import { authed, body, json } from "@/lib/api";
import { destroySession } from "@/lib/auth/session";
import { db, schema } from "@/lib/db";
import { deleteUserFiles } from "@/lib/files";
import { normalizeEmail } from "@/lib/users";

const Input = z.object({ confirm: z.literal("DELETE") });

/**
 * Deletes the account and everything tied to it (cascades), plus uploaded files. Files go first: if they can't be
 * removed the request fails with the account still there to try again, never "Something went wrong" after the account
 * is already gone with the resume left on disk (#2140).
 */
export const DELETE = authed(async (req, { user }) => {
  await body(req, Input);
  await deleteUserFiles(user.id);
  // Invites and access requests are kept by email, not user id, so the cascade misses them (#2349).
  const email = normalizeEmail(user.email);
  await db.transaction(async (tx) => {
    await tx.delete(schema.accessRequests).where(eq(schema.accessRequests.email, email));
    await tx.delete(schema.invites).where(eq(schema.invites.email, email));
    await tx.delete(schema.users).where(eq(schema.users.id, user.id));
  });
  await destroySession();
  return json({ ok: true });
});
