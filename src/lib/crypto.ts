import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

/**
 * Password hashing and token utilities.
 *
 * This module deliberately has no application imports (no db, no next/*) so
 * it can be unit-tested directly with `node --test`.
 *
 * Security notes
 *  - scrypt runs asynchronously on the libuv threadpool: a burst of login
 *    attempts no longer blocks the whole Node event loop (the previous
 *    scryptSync implementation froze every concurrent request).
 *  - Tokens stored in the database are SHA-256 digests, never raw values, so
 *    a database leak or backup exposure cannot be replayed as a session.
 */

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, KEY_LENGTH)).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== KEY_LENGTH) return false;
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

/**
 * A syntactically valid scrypt hash for an unguessable throwaway password.
 * When a login targets an email with no account, we still verify against
 * this value so "unknown email" and "wrong password" take the same time —
 * otherwise response timing reveals which emails are registered.
 */
export const DUMMY_PASSWORD_HASH =
  "scrypt$fdbae42fd57f7e26eb24a20d4b9fecd8$52329061d324c4551217d57c2163b680" +
  "62cdb07a130d0f924b55f44f9c5aee4bf9da150d96892c9bbb5916d6fe5cafd2" +
  "9b8ca32a442da71963632d8efd19a79f";

/** One-way digest used for storing reset tokens and session tokens at rest. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Generate an unguessable URL-safe token (hex, 2×bytes characters long). */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}
