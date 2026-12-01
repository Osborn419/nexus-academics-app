/**
 * TEMPORARY build-time diagnostic (removed once the connection is confirmed).
 *
 * Prints only non-secret facts about the database the deployment is configured
 * with: hostname, port, masked user, database name, and whether the catalogue
 * tables exist and how many rows they hold. The password never leaves the
 * environment and is never logged.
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
      ssl: /sslmode=/.test(u.search) ? "sslmode-param" : "default",
    };
  } catch {
    return { error: "unparseable or missing" };
  }
}

async function main() {
  console.log(`DBPROBE|configured|${JSON.stringify(describe(url))}`);
  if (!url) return;

  const client = new Client({
    connectionString: url,
    connectionTimeoutMillis: 8000,
    statement_timeout: 8000,
    ssl: { rejectUnauthorized: false },
  });

  const started = Date.now();
  try {
    await client.connect();
    const base = await client.query("select current_database() db, current_user usr, version() v");
    console.log(`DBPROBE|connected|${Date.now() - started}ms|${JSON.stringify(base.rows[0]).slice(0, 220)}`);

    const tables = await client.query(
      `select table_name from information_schema.tables
        where table_schema = 'public' and table_name in ('courses','materials','quizzes','questions','settings','academic_terms')
        order by table_name`,
    );
    console.log(`DBPROBE|tables|${JSON.stringify(tables.rows.map((r) => r.table_name))}`);

    for (const table of ["courses", "materials", "quizzes", "questions", "academic_terms"]) {
      try {
        const res = await client.query(`select count(*)::int n from ${table}`);
        console.log(`DBPROBE|count|${table}|${res.rows[0].n}`);
      } catch (error) {
        console.log(`DBPROBE|count|${table}|ERROR|${String(error.message).slice(0, 90)}`);
      }
    }
  } catch (error) {
    console.log(`DBPROBE|failed|${Date.now() - started}ms|${String(error.message).slice(0, 200)}`);
  } finally {
    try {
      await client.end();
    } catch {}
  }
}

main().catch((error) => console.log(`DBPROBE|crashed|${String(error.message).slice(0, 200)}`));
