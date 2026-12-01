import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAccess, deniedStatus } from "../src/lib/access-core.ts";

const anon = { isMember: false, isStaff: false, isEnrolled: false, hasLicense: false };
const member = { ...anon, isMember: true };
const enrolled = { ...member, isEnrolled: true };
const licensed = { ...member, hasLicense: true };
const staff = { isMember: true, isStaff: true, isEnrolled: false, hasLicense: false };

const published = (access) => ({ access, published: true });

test("public resources are open to everyone", () => {
  for (const viewer of [anon, member, enrolled, licensed, staff]) {
    const d = resolveAccess(published("public"), viewer);
    assert.equal(d.visible, true);
    assert.equal(d.accessible, true);
  }
});

test("member resources are visible but locked for anonymous viewers", () => {
  const d = resolveAccess(published("member"), anon);
  assert.deepEqual(d, { visible: true, accessible: false, reason: "requires-sign-in" });
  assert.equal(deniedStatus(d), 401);
  assert.equal(resolveAccess(published("member"), member).accessible, true);
});

test("enrolled resources lock out non-enrolled members", () => {
  const d = resolveAccess(published("enrolled"), member);
  assert.deepEqual(d, { visible: true, accessible: false, reason: "requires-enrolment" });
  assert.equal(deniedStatus(d), 403);
  assert.equal(resolveAccess(published("enrolled"), enrolled).accessible, true);
  assert.equal(resolveAccess(published("enrolled"), anon).accessible, false);
});

test("licensed resources require the licence even when enrolled", () => {
  assert.equal(resolveAccess(published("licensed"), enrolled).accessible, false);
  assert.equal(resolveAccess(published("licensed"), licensed).accessible, true);
  assert.equal(deniedStatus(resolveAccess(published("licensed"), member)), 403);
});

test("staff bypass every gate", () => {
  for (const access of ["public", "member", "enrolled", "licensed"]) {
    assert.equal(resolveAccess(published(access), staff).accessible, true);
  }
});

test("unpublished resources are invisible to everyone except staff", () => {
  const resource = { access: "public", published: false };
  for (const viewer of [anon, member, enrolled, licensed]) {
    const d = resolveAccess(resource, viewer);
    assert.deepEqual(d, { visible: false, accessible: false, reason: "unpublished" });
    assert.equal(deniedStatus(d), 404);
  }
  assert.equal(resolveAccess(resource, staff).accessible, true);
});

test("unknown access level fails closed", () => {
  const d = resolveAccess({ access: "mystery", published: true }, enrolled);
  assert.equal(d.accessible, false);
});
