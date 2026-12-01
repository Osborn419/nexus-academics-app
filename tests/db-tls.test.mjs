import { test } from "node:test";
import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import {
  isSupabaseHost,
  parseDatabaseUrl,
  resolveSsl,
  SUPABASE_PROD_CA_PEM,
  SUPABASE_PROD_CA_SHA256,
} from "../src/db/tls.ts";

const POOLER = "postgresql://postgres.abcdefghijklmnopqrst:pw@aws-0-eu-west-2.pooler.supabase.com:6543/postgres";
const DIRECT = "postgresql://postgres:pw@db.abcdefghijklmnopqrst.supabase.co:5432/postgres";
const OTHER = "postgresql://user:pw@db.example.com:5432/app";
const LOCAL = "postgresql://postgres:pw@localhost:5432/app";

// --- certificate provenance -------------------------------------------------

test("the bundled CA is Supabase Root 2021 CA, pinned by fingerprint", () => {
  const cert = new X509Certificate(SUPABASE_PROD_CA_PEM);
  assert.equal(cert.fingerprint256, SUPABASE_PROD_CA_SHA256);
  assert.match(cert.subject, /CN=Supabase Root 2021 CA/);
  assert.equal(cert.subject, cert.issuer, "root CA must be self-signed");
});

test("the bundled CA is currently within its validity window", () => {
  const cert = new X509Certificate(SUPABASE_PROD_CA_PEM);
  const now = Date.now();
  assert.ok(new Date(cert.validFrom).getTime() < now, "CA not yet valid");
  assert.ok(new Date(cert.validTo).getTime() > now, "CA expired — rotate it");
});

// --- TLS policy -------------------------------------------------------------

test("Supabase pooler is verified against the Supabase root, not left unverified", () => {
  const { url } = parseDatabaseUrl(POOLER);
  const ssl = resolveSsl(url, {});
  assert.notEqual(ssl, false);
  assert.equal(ssl.rejectUnauthorized, true, "verification must stay on");
  assert.ok(Array.isArray(ssl.ca) && ssl.ca.includes(SUPABASE_PROD_CA_PEM));
});

test("verification is on by default for every other remote host", () => {
  const { url } = parseDatabaseUrl(OTHER);
  const ssl = resolveSsl(url, {});
  assert.notEqual(ssl, false);
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.ca, undefined, "non-Supabase hosts use the system trust store");
});

test("the direct Supabase database host is also trusted via the bundled root", () => {
  const { url } = parseDatabaseUrl(DIRECT);
  const ssl = resolveSsl(url, {});
  assert.equal(ssl.rejectUnauthorized, true);
  assert.ok(ssl.ca.includes(SUPABASE_PROD_CA_PEM));
});

test("local development connections skip TLS", () => {
  const { url } = parseDatabaseUrl(LOCAL);
  assert.equal(resolveSsl(url, {}), false);
});

test("opting out of TLS is possible but only when asked for explicitly", () => {
  const { url } = parseDatabaseUrl(POOLER);
  assert.equal(resolveSsl(url, { PGSSLMODE: "disable" }), false);
  assert.deepEqual(resolveSsl(url, { PGSSLMODE: "no-verify" }), { rejectUnauthorized: false });
  assert.equal(resolveSsl(url, { PGSSLMODE: "NO-VERIFY" }).rejectUnauthorized, false);
});

test("host classification covers pooler, api and direct hosts", () => {
  for (const host of [
    "aws-0-eu-west-2.pooler.supabase.com",
    "abcdefghijklmnopqrst.supabase.co",
    "supabase.com",
  ]) {
    assert.equal(isSupabaseHost(host), true, host);
  }
  for (const host of ["example.com", "notsupabase.com", "supabase.com.evil.test"]) {
    assert.equal(isSupabaseHost(host), false, host);
  }
});

// --- connection string normalisation ---------------------------------------

test("TLS parameters are stripped so this policy always wins", () => {
  const { connectionString, url } = parseDatabaseUrl(`${POOLER}?sslmode=require&uselibpqcompat=true`);
  assert.doesNotMatch(connectionString, /sslmode|uselibpqcompat/);
  assert.equal(url.hostname, "aws-0-eu-west-2.pooler.supabase.com");
});

test("non-TLS parameters survive, so a pasted pooling flag is preserved", () => {
  const { connectionString } = parseDatabaseUrl(`${POOLER}?sslmode=require&pgbouncer=true&connect_timeout=10`);
  assert.doesNotMatch(connectionString, /sslmode/);
  assert.match(connectionString, /pgbouncer=true/);
  assert.match(connectionString, /connect_timeout=10/);
});

test("credentials and port survive normalisation untouched", () => {
  const { connectionString, url } = parseDatabaseUrl(`${POOLER}?sslmode=require`);
  const parsed = new URL(connectionString);
  assert.equal(parsed.port, "6543");
  assert.equal(parsed.username, "postgres.abcdefghijklmnopqrst");
  assert.equal(parsed.password, "pw");
  assert.equal(url.pathname, "/postgres");
});

test("a URL with only TLS parameters loses the dangling question mark", () => {
  const { connectionString } = parseDatabaseUrl(`${POOLER}?sslmode=require`);
  assert.ok(!connectionString.endsWith("?"));
  assert.equal(connectionString, POOLER);
});

test("an unusable DATABASE_URL fails loudly instead of connecting somewhere else", () => {
  assert.throws(() => parseDatabaseUrl("not a url"), /valid PostgreSQL connection URL/);
});
