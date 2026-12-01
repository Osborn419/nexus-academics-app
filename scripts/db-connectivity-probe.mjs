/**
 * TEMPORARY build-time diagnostic (removed once the connection is confirmed).
 *
 * Prints only non-secret facts about the database the deployment is configured
 * with: hostname, port, masked user, database name, and how many rows the
 * catalogue tables hold. The password never leaves the environment and is
 * never logged.
 */
import { Client } from "pg";

const url = process.env.DATABASE_URL || "";

function describe(value) {
  try {
    const u = new URL(value);
    return {
      host: u.hostname,
      port: u.port || "(default)",
      user: (u.username || "").replace(/^(.{3}).*(.{2})$/, "$1***$2"),
      database: (u.pathname || "/").slice(1),
      ssl: u.search || "(none)",
    };
  } catch {
    return { error: "unparseable or missing" };
  }
}

function variants(base) {
  const out = [{ name: "as-configured", url: base }];
  try {
    const u = new URL(base);
    if (u.searchParams.has("sslmode")) {
      const stripped = new URL(base);
      stripped.searchParams.delete("sslmode");
      stripped.searchParams.delete("uselibpqcompat");
      out.push({ name: "no-sslmode-param", url: stripped.toString() });
      const compat = new URL(base);
      compat.searchParams.set("uselibpqcompat", "true");
      out.push({ name: "libpq-compat", url: compat.toString() });
    }
  } catch {
    /* ignore */
  }
  return out;
}

async function probe(name, connectionString) {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 8000,
    statement_timeout: 8000,
    ssl: { rejectUnauthorized: false },
  });
  const started = Date.now();
  try {
    await client.connect();
    const tables = ["courses", "materials", "quizzes", "questions", "academic_terms"];
    const counts = {};
    for (const table of tables) {
      const res = await client.query(`select count(*)::int as n from public.${table}`);
      counts[table] = res.rows[0].n;
    }
    console.log(`DBPROBE|${name}|ok|${Date.now() - started}ms|${JSON.stringify(counts)}`);
  } catch (error) {
    const message = String(error && error.message ? error.message : error).slice(0, 200);
    console.log(`DBPROBE|${name}|failed|${Date.now() - started}ms|${message}`);
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  console.log(`DBPROBE|configured|${JSON.stringify(describe(url))}`);
  if (!url) return;
  for (const variant of variants(url)) {
    await probe(variant.name, variant.url);
  }
}

main().catch((error) => {
  console.log(`DBPROBE|fatal|${String(error && error.message).slice(0, 200)}`);
});
