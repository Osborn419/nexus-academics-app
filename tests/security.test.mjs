import test from "node:test";
import assert from "node:assert/strict";
import { secureShuffle } from "../src/lib/shuffle.ts";
import {
  DUMMY_PASSWORD_HASH,
  generateToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "../src/lib/crypto.ts";
import { clientIpFrom, evaluateWindow } from "../src/lib/rate-limit-core.ts";
import { accountActionError } from "../src/lib/account-guard.ts";

/* ------------------------------------------------------- question shuffle */

test("secureShuffle returns a permutation and never mutates its input", () => {
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const frozen = [...input];
  const output = secureShuffle(input);
  assert.deepEqual(input, frozen, "input must not be mutated");
  assert.equal(output.length, input.length);
  assert.deepEqual([...output].sort((a, b) => a - b), frozen);
});

test("secureShuffle actually randomises order across sittings", () => {
  // The quiz page previously computed a shuffle and then discarded it, so
  // every student saw identical ordering. With 8 items the chance of 25
  // honest shuffles all matching the original order is (1/40320)^25 ≈ 0.
  const input = [1, 2, 3, 4, 5, 6, 7, 8];
  const orders = new Set();
  for (let i = 0; i < 25; i++) orders.add(secureShuffle(input).join(","));
  assert.ok(orders.size > 1, "repeated shuffles must produce differing orders");
});

test("secureShuffle handles empty and single-item arrays", () => {
  assert.deepEqual(secureShuffle([]), []);
  assert.deepEqual(secureShuffle(["only"]), ["only"]);
});

/* ------------------------------------------------------ password hashing */

test("async scrypt hash verifies the correct password and rejects others", async () => {
  const hash = await hashPassword("Correct-horse-9");
  assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(await verifyPassword("Correct-horse-9", hash), true);
  assert.equal(await verifyPassword("wrong-password-9", hash), false);
});

test("hashes are salted: same password, different hash, both verify", async () => {
  const a = await hashPassword("same-password-1");
  const b = await hashPassword("same-password-1");
  assert.notEqual(a, b);
  assert.equal(await verifyPassword("same-password-1", a), true);
  assert.equal(await verifyPassword("same-password-1", b), true);
});

test("malformed stored hashes are rejected without throwing", async () => {
  assert.equal(await verifyPassword("x", ""), false);
  assert.equal(await verifyPassword("x", "plaintext"), false);
  assert.equal(await verifyPassword("x", "bcrypt$ab$cd"), false);
  assert.equal(await verifyPassword("x", "scrypt$deadbeef$short"), false);
});

test("the timing-equalisation dummy hash is well-formed and never matches", async () => {
  // It must take the FULL scrypt verification path (not an early return),
  // otherwise unknown-email logins stay measurably faster.
  assert.match(DUMMY_PASSWORD_HASH, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(await verifyPassword("any-guess-at-all-1", DUMMY_PASSWORD_HASH), false);
});

/* ------------------------------------------------------------ token store */

test("hashToken is a stable one-way SHA-256 digest", () => {
  const token = generateToken(32);
  assert.equal(token.length, 64);
  const digest = hashToken(token);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digest, hashToken(token), "digest must be deterministic");
  assert.notEqual(digest, token, "stored value must differ from the cookie value");
});

test("generated tokens are unique and sized by the byte argument", () => {
  assert.notEqual(generateToken(32), generateToken(32));
  assert.equal(generateToken(16).length, 32);
});

/* ------------------------------------------------------------ rate limits */

test("rate limit window allows up to the limit then blocks with retry info", () => {
  const now = 1_000_000;
  const windowMs = 900_000; // 15 minutes
  let state = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const decision = evaluateWindow(state, now + attempt, 5, windowMs);
    assert.equal(decision.allowed, true, `attempt ${attempt} should pass`);
    state = decision.next;
  }
  const blocked = evaluateWindow(state, now + 10, 5, windowMs);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.ok(blocked.retryAfterSeconds <= 900);
});

test("rate limit window resets after it expires", () => {
  const windowMs = 60_000;
  let decision = evaluateWindow(null, 0, 2, windowMs);
  decision = evaluateWindow(decision.next, 1, 2, windowMs);
  decision = evaluateWindow(decision.next, 2, 2, windowMs); // over the limit
  assert.equal(decision.allowed, false);
  const afterExpiry = evaluateWindow(decision.next, windowMs + 1, 2, windowMs);
  assert.equal(afterExpiry.allowed, true);
  assert.equal(afterExpiry.next.count, 1);
});

test("client IP extraction takes the first forwarded hop and is bounded", () => {
  assert.equal(clientIpFrom("203.0.113.9, 10.0.0.1"), "203.0.113.9");
  assert.equal(clientIpFrom(null), "unknown");
  assert.equal(clientIpFrom(""), "unknown");
  assert.equal(clientIpFrom("x".repeat(200)), "unknown");
});

/* --------------------------------------------------- owner protection */

test("the owner account can never be deleted, not even by an admin", () => {
  const owner = { id: 1, role: "owner" };
  const admin = { id: 2, role: "admin" };
  assert.match(accountActionError("delete", admin, owner) ?? "", /owner account cannot be deleted/i);
  assert.match(accountActionError("delete", owner, owner) ?? "", /cannot delete your own/i);
});

test("only the owner can delete another administrator", () => {
  const owner = { id: 1, role: "owner" };
  const admin = { id: 2, role: "admin" };
  const otherAdmin = { id: 3, role: "admin" };
  assert.ok(accountActionError("delete", admin, otherAdmin), "admin must not remove an admin");
  assert.equal(accountActionError("delete", owner, otherAdmin), null);
  assert.equal(accountActionError("delete", owner, { id: 9, role: "student" }), null);
});

test("an admin cannot mint a reset link for the owner or for staff", () => {
  const owner = { id: 1, role: "owner" };
  const admin = { id: 2, role: "admin" };
  const student = { id: 4, role: "student" };
  assert.ok(accountActionError("reset", admin, owner), "admin must not reset the owner");
  assert.ok(accountActionError("reset", admin, { id: 3, role: "admin" }), "admin must not reset staff");
  assert.equal(accountActionError("reset", owner, owner), null);
  assert.equal(accountActionError("reset", admin, student), null);
});

test("role changes stay owner-only and the owner role is immutable", () => {
  const owner = { id: 1, role: "owner" };
  const admin = { id: 2, role: "admin" };
  assert.ok(accountActionError("role", admin, { id: 4, role: "student" }));
  assert.ok(accountActionError("role", owner, owner), "owner role cannot be reassigned here");
  assert.equal(accountActionError("role", owner, { id: 4, role: "student" }), null);
});
