import { cache } from "react";
import { cookies } from "next/headers";
import { and, eq, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { passwordResetTokens, profiles, sessions } from "@/db/schema";
import {
  DUMMY_PASSWORD_HASH,
  generateToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "@/lib/crypto";

import { SESSION_COOKIE } from "@/lib/cookies";

export { SESSION_COOKIE };
export { hashPassword, verifyPassword, hashToken, DUMMY_PASSWORD_HASH };

const SESSION_DAYS = 30;
const RESET_MINUTES = 60;

/* ---------------------------------------------------------- password utils */

export function validatePassword(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 100) return "Use fewer than 100 characters.";
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password))
    return "Include at least one letter and one number.";
  return null;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function displayNameFor(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  return trimmed.slice(0, 60);
}

/* ----------------------------------------------------------------- sessions */

/**
 * Sessions are stored as SHA-256 digests of the cookie token. A database
 * leak therefore cannot be replayed as a login. Sessions created before this
 * change stored the raw token; they are still honoured and are upgraded to
 * the hashed form the first time they are seen (so nobody is logged out by
 * the security fix).
 */
export async function createSession(profileId: number): Promise<string> {
  const token = generateToken(32);
  await db.insert(sessions).values({
    token: hashToken(token),
    profileId,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000),
  });
  return token;
}

export async function destroySession(token: string | undefined): Promise<void> {
  if (!token) return;
  await db.delete(sessions).where(inArray(sessions.token, [hashToken(token), token]));
}

export type Profile = {
  id: number;
  name: string;
  email: string;
  displayName: string;
  role: "student" | "moderator" | "admin" | "owner" | string;
};

/** Staff roles get full administrative access to the dashboard and admin APIs. */
export function isStaffRole(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** Moderators (and staff) may moderate forum content. */
export function isModeratorRole(role: string | null | undefined): boolean {
  return role === "moderator" || isStaffRole(role);
}

/** Current profile — one query per request thanks to React cache(). */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const hashed = hashToken(token);
  const rows = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      displayName: profiles.displayName,
      role: profiles.role,
      storedToken: sessions.token,
    })
    .from(sessions)
    .innerJoin(profiles, eq(sessions.profileId, profiles.id))
    .where(and(inArray(sessions.token, [hashed, token]), gt(sessions.expiresAt, new Date())))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  // Legacy plaintext session: upgrade it to the hashed form in place.
  if (row.storedToken === token && row.storedToken !== hashed) {
    try {
      await db.update(sessions).set({ token: hashed }).where(eq(sessions.token, token));
    } catch {
      // Best-effort: the session keeps working either way.
    }
  }

  return { id: row.id, name: row.name, email: row.email, displayName: row.displayName, role: row.role };
});

export async function isAdminProfile(profile: Profile | null): Promise<boolean> {
  return isStaffRole(profile?.role);
}

/**
 * True when the platform owner account (or a legacy 'admin' from before
 * migration 005) already exists — guards the one-time setup endpoint.
 */
export async function adminExists(): Promise<boolean> {
  const rows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(inArray(profiles.role, ["owner", "admin"]))
    .limit(1);
  return rows.length > 0;
}

/* ------------------------------------------------------------ reset tokens */

export async function createPasswordResetToken(profileId: number): Promise<string> {
  const token = generateToken(32);
  await db.insert(passwordResetTokens).values({
    token: hashToken(token),
    profileId,
    expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000),
  });
  return token;
}

export async function consumePasswordResetToken(
  token: string,
): Promise<number | null> {
  const hashed = hashToken(token);
  const rows = await db
    .select()
    .from(passwordResetTokens)
    .where(
      and(
        eq(passwordResetTokens.token, hashed),
        gt(passwordResetTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  await db.delete(passwordResetTokens).where(eq(passwordResetTokens.token, hashed));
  return row.profileId;
}
