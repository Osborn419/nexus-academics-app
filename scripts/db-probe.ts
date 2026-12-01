/**
 * TEMPORARY build-time verification probe (removed before merge).
 *
 * Runs inside a Vercel *preview* build using the app's real TLS policy, and
 * prints only non-secret facts. SELECT-only: it never writes, migrates or seeds.
 *
 * It first reports what DATABASE_URL points at, then tests the pooler cluster
 * candidates for this project (Supabase assigns projects to aws-0- or aws-1-
 * clusters per region), so the correct endpoint can be identified without
 * anyone pasting credentials anywhere.
 */
import { Client } from "pg";
import { isSupabaseHost, parseDatabaseUrl, resolveSsl } from "../src/db/tls.ts";

const raw = process.env.DATABASE_URL ?? "";
const TIMEOUT = 6000;

function mask(value: string): string {
  return value.replace(/^(.{3}).*(.{2})$/, "$1***$2");
}

function describe(url: URL) {
  return {
    host: url.hostname,
    port: url.port || "(default)",
    user: mask(url.username),
    database: url.pathname.slice(1),
    supabaseHost: isSupabaseHost(url.hostname),
  };
}

async function count(client: Client) {
  const out: Record<string, number> = {};
  for (const table of ["courses", "materials", "quizzes", "questions", "flashcards", "settings"]) {
    const res = await client.query(`select count(*)::int as n from public.${table}`);
    out[table] = (res.rows[0] as { n: number }).n;
  }
  return out;
}

async function tryUrl(label: string, candidate: URL): Promise<boolean> {
  const ssl = resolveSsl(candidate);
  const client = new Client({
    connectionString: candidate.toString(),
    ssl,
    connectionTimeoutMillis: TIMEOUT,
    statement_timeout: TIMEOUT,
  });
  const started = Date.now();
  try {
    await client.connect();
    const session = await client.query(
      "select current_database() as db, current_user as usr, version() as v",
    );
    const row = session.rows[0] as { db: string; usr: string; v: string };
    console.log(
      `DBPROBE|ok|${label}|${JSON.stringify({
        host: candidate.hostname,
        port: candidate.port,
        user: mask(candidate.username),
        database: row.db,
        sessionUser: mask(row.usr),
        version: String(row.v).split(" on ")[0].trim(),
        verify: ssl === false ? "off" : ssl.rejectUnauthorized === true,
        ms: Date.now() - started,
      })}`,
    );
    const counts = await count(client);
    console.log(`DBPROBE|counts|${label}|${JSON.stringify(counts)}`);
    const codes = await client.query(
      "select string_agg(code, ', ' order by code) as codes from public.courses",
    );
    console.log(`DBPROBE|codes|${(codes.rows[0] as { codes: string | null }).codes ?? "(none)"}`);
    const joined = await client.query(`
      select
        (select count(*)::int from public.materials m join public.courses c on c.id = m.course_id) as materials_joined,
        (select count(*)::int from public.quizzes q join public.courses c on c.id = q.course_id) as quizzes_joined,
        (select count(*)::int from public.questions qq join public.quizzes q on q.id = qq.quiz_id) as questions_joined,
        (select coalesce(sum(points), 0)::int from public.questions) as question_points
    `);
    console.log(`DBPROBE|join|${JSON.stringify(joined.rows[0])}`);
    return true;
  } catch (error) {
    console.log(
      `DBPROBE|fail|${label}|${JSON.stringify({
        host: candidate.hostname,
        port: candidate.port,
        ms: Date.now() - started,
        error: String((error as Error)?.message ?? error).slice(0, 160),
      })}`,
    );
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function main(): Promise<void> {
  console.log(
    `DBPROBE|env|${JSON.stringify({ present: raw.length > 0, length: raw.length })}`,
  );
  if (!raw) return;

  const { url } = parseDatabaseUrl(raw);
  console.log(`DBPROBE|target|${JSON.stringify(describe(url))}`);

  const ssl = resolveSsl(url);
  console.log(
    `DBPROBE|tls|${JSON.stringify({
      enabled: ssl !== false,
      verify: ssl === false ? "off" : ssl.rejectUnauthorized === true,
      caBundled: ssl !== false && Array.isArray(ssl.ca) && ssl.ca.length > 0,
    })}`,
  );

  // 1. What is configured.
  if (await tryUrl("configured", new URL(url.toString()))) return;

  // 2. Pooler cluster candidates for this project (host only; same credentials).
  const ref = url.username.split(".").pop() ?? "";
  const hostMatch = /^aws-\d+-([a-z0-9-]+)\.pooler\.supabase\.com$/.exec(url.hostname);
  const region = hostMatch?.[1] ?? "eu-west-2";

  if (!ref) return;
  for (const cluster of ["aws-0", "aws-1"]) {
    for (const port of ["6543", "5432"]) {
      const candidate = new URL(url.toString());
      candidate.hostname = `${cluster}-${region}.pooler.supabase.com`;
      candidate.port = port;
      if (await tryUrl(`${cluster}-${port}`, candidate)) return;
    }
  }

  // 3. Direct host as a last resort (IPv6-only; expected to fail from Vercel).
  const direct = new URL(url.toString());
  direct.hostname = `db.${ref}.supabase.co`;
  direct.port = "5432";
  await tryUrl("direct", direct);

  console.log("DBPROBE|done|no working endpoint found");
}

main().catch((error) => {
  console.log(`DBPROBE|fatal|${String((error as Error)?.message ?? error).slice(0, 200)}`);
});
