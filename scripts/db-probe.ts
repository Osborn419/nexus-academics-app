/**
 * TEMPORARY build-time verification probe (removed before merge).
 *
 * Runs inside a Vercel *preview* build, using the same TLS policy the app uses,
 * and prints only non-secret facts: host, port, masked user, database name,
 * whether certificate verification is on, and read-only counts.
 *
 * It performs SELECT statements only. It never writes, migrates or seeds, and
 * it never prints the password or the connection string.
 */
import { Client } from "pg";
import { isSupabaseHost, parseDatabaseUrl, resolveSsl } from "../src/db/tls.ts";

const raw = process.env.DATABASE_URL ?? "";

function mask(value: string): string {
  return value.replace(/^(.{3}).*(.{2})$/, "$1***$2");
}

async function main(): Promise<void> {
  console.log(`DBPROBE|env|${JSON.stringify({ present: raw.length > 0, length: raw.length })}`);
  if (!raw) return;

  const { url, connectionString } = parseDatabaseUrl(raw);
  console.log(
    `DBPROBE|target|${JSON.stringify({
      host: url.hostname,
      port: url.port || "(default)",
      user: mask(url.username),
      database: url.pathname.slice(1),
      supabaseHost: isSupabaseHost(url.hostname),
      port6543: url.port === "6543",
      sslParamsInUrl: /sslmode|sslrootcert|uselibpqcompat/.test(raw),
    })}`,
  );

  const ssl = resolveSsl(url);
  console.log(
    `DBPROBE|tls|${JSON.stringify({
      enabled: ssl !== false,
      verify: ssl === false ? "off" : ssl.rejectUnauthorized === true,
      caBundled: ssl !== false && Array.isArray(ssl.ca) && ssl.ca.length > 0,
    })}`,
  );

  const client = new Client({
    connectionString,
    ssl,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
  });

  const started = Date.now();
  try {
    await client.connect();
    console.log(`DBPROBE|connect|ok|${Date.now() - started}ms`);

    const session = await client.query(
      "select current_database() as db, current_user as usr, version() as v",
    );
    const row = session.rows[0] as { db: string; usr: string; v: string };
    console.log(
      `DBPROBE|session|${JSON.stringify({
        database: row.db,
        user: row.usr,
        version: String(row.v).split(" on ")[0].trim(),
      })}`,
    );

    for (const table of ["courses", "materials", "quizzes", "questions", "flashcards", "settings"]) {
      const res = await client.query(`select count(*)::int as n from public.${table}`);
      console.log(`DBPROBE|count|${table}|${(res.rows[0] as { n: number }).n}`);
    }

    const codes = await client.query(
      "select string_agg(code, ', ' order by code) as codes from public.courses",
    );
    console.log(`DBPROBE|codes|${(codes.rows[0] as { codes: string | null }).codes ?? "(none)"}`);

    const points = await client.query("select coalesce(sum(points), 0)::int as p from public.questions");
    console.log(`DBPROBE|question_points|${(points.rows[0] as { p: number }).p}`);

    // Exercises the columns whose absence broke /courses on the old database.
    const columns = await client.query(`
      select
        (select count(*)::int from information_schema.columns
          where table_schema = 'public' and table_name = 'materials'
            and column_name in ('access', 'offering_id', 'content', 'week')) as materials_cols,
        (select count(*)::int from information_schema.columns
          where table_schema = 'public' and table_name = 'quizzes'
            and column_name in ('mode', 'offering_id', 'time_limit_minutes', 'published')) as quizzes_cols
    `);
    console.log(`DBPROBE|columns|${JSON.stringify(columns.rows[0])}`);

    // End-to-end read across the seeded relationships.
    const joined = await client.query(`
      select
        (select count(distinct m.id) from public.courses c join public.materials m on m.course_id = c.id) as materials_joined,
        (select count(distinct q.id) from public.courses c join public.quizzes q on q.course_id = c.id) as quizzes_joined,
        (select count(distinct qq.id) from public.quizzes q join public.questions qq on qq.quiz_id = q.id) as questions_joined,
        (select count(distinct f.id) from public.courses c join public.flashcards f on f.course_id = c.id) as flashcards_joined
    `);
    console.log(`DBPROBE|join|${JSON.stringify(joined.rows[0])}`);

    const terms = await client.query(
      "select name, academic_year, is_current from public.academic_terms where is_current limit 1",
    );
    console.log(`DBPROBE|term|${JSON.stringify(terms.rows[0] ?? null)}`);
  } catch (error) {
    const message = String((error as Error)?.message ?? error).slice(0, 240);
    console.log(`DBPROBE|failed|${Date.now() - started}ms|${message}`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  console.log(`DBPROBE|fatal|${String((error as Error)?.message ?? error).slice(0, 240)}`);
});
