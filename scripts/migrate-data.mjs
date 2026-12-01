#!/usr/bin/env node
/**
 * Nexus Academics — data migration (SOURCE database → TARGET database).
 *
 * Copies every academic record from an existing Nexus Academics database
 * (e.g. the development database that holds the IT catalogue, materials,
 * quizzes and accounts) into the new production database, which must already
 * carry migrations 001–007.
 *
 * Guarantees:
 *   - READS ONLY from the source — it never writes to or deletes from it.
 *   - Preserves primary keys, foreign keys and timestamps exactly.
 *   - Password hashes are copied verbatim (same scrypt format) — every
 *     student signs in with their existing password.
 *   - Idempotent: re-running skips rows that already exist (ON CONFLICT DO
 *     NOTHING), so a crashed run can simply be restarted.
 *   - The single legacy 'admin' account becomes the 'owner' on the target
 *     (the target enforces exactly one owner).
 *   - Sequences are resynchronised so new inserts don't collide.
 *
 * Usage:
 *   SOURCE_DATABASE_URL=postgres://... TARGET_DATABASE_URL=postgres://... \
 *     node scripts/migrate-data.mjs            # dry run: counts only
 *   ... node scripts/migrate-data.mjs --execute  # perform the copy
 *   ... node scripts/migrate-data.mjs --verify   # compare row counts only
 */

import pg from "pg";

const EXECUTE = process.argv.includes("--execute");
const VERIFY_ONLY = process.argv.includes("--verify");

/** Copy order respects foreign keys. Ephemeral tables are skipped on purpose:
 *  sessions and password_reset_tokens (users simply sign in again; reset links
 *  expire within an hour anyway) and rate_limits (counters). */
const TABLES = [
  "profiles",
  "courses",
  "enrolments",
  "course_progress",
  "files", // bytea payloads — copied in small batches
  "materials",
  "bookmarks",
  "quizzes",
  "questions",
  "attempts",
  "forum_threads",
  "forum_replies",
  "forum_reports",
  "assignments",
  "assignment_submissions",
  "announcements",
  "notifications",
  "study_sessions",
  "presentations",
  "flashcards",
  "settings",
];

/** Tables whose rows can be large (bytea) — use a smaller batch size. */
const HEAVY = new Set(["files", "assignment_submissions"]);

function connect(url, label) {
  if (!url) {
    console.error(`Missing ${label}. Set it in the environment.`);
    process.exit(1);
  }
  return new pg.Client({ connectionString: url, ssl: url.includes("localhost") || url.includes("127.0.0.1") ? undefined : { rejectUnauthorized: false } });
}

async function columns(client, table) {
  const result = await client.query(
    `select column_name from information_schema.columns
     where table_schema = 'public' and table_name = $1 order by ordinal_position`,
    [table],
  );
  return result.rows.map((row) => row.column_name);
}

async function rowCount(client, table) {
  try {
    const result = await client.query(`select count(*)::int as n from "${table}"`);
    return result.rows[0].n;
  } catch {
    return null; // table missing
  }
}

async function primaryKey(client, table) {
  const result = await client.query(
    `select a.attname from pg_index i
     join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = ('public."' || $1 || '"')::regclass and i.indisprimary`,
    [table],
  );
  return result.rows.map((row) => row.attname);
}

async function copyTable(source, target, table) {
  const sourceCols = await columns(source, table);
  const targetCols = await columns(target, table);
  if (sourceCols.length === 0) {
    console.log(`  ${table}: not present in source — skipped`);
    return { copied: 0, skipped: true };
  }
  // Only columns both sides share: new target columns keep their defaults
  // (e.g. materials.access defaults to 'public'); source-only columns are
  // ignored.
  const cols = sourceCols.filter((col) => targetCols.includes(col));
  const pk = await primaryKey(target, table);
  const conflict = pk.length ? `on conflict (${pk.map((c) => `"${c}"`).join(",")}) do nothing` : "on conflict do nothing";
  const orderBy = sourceCols.includes("id") ? `order by "id"` : pk.length ? `order by ${pk.map((c) => `"${c}"`).join(",")}` : "";
  const batchSize = HEAVY.has(table) ? 25 : 500;

  let offset = 0;
  let copied = 0;
  for (;;) {
    const { rows } = await source.query(
      `select ${cols.map((c) => `"${c}"`).join(",")} from "${table}" ${orderBy} limit ${batchSize} offset ${offset}`,
    );
    if (rows.length === 0) break;
    for (const row of rows) {
      const values = cols.map((col) => row[col]);
      const params = cols.map((_, i) => `$${i + 1}`).join(",");
      const result = await target.query(
        `insert into "${table}" (${cols.map((c) => `"${c}"`).join(",")}) values (${params}) ${conflict}`,
        values,
      );
      copied += result.rowCount ?? 0;
    }
    offset += rows.length;
    if (rows.length < batchSize) break;
  }
  return { copied, total: offset };
}

async function resyncSequences(target) {
  const { rows } = await target.query(`
    select t.relname as table, a.attname as column,
           pg_get_serial_sequence('public.' || quote_ident(t.relname), a.attname) as seq
    from pg_class t
    join pg_attribute a on a.attrelid = t.oid
    where t.relkind = 'r' and t.relnamespace = 'public'::regnamespace
      and pg_get_serial_sequence('public.' || quote_ident(t.relname), a.attname) is not null`);
  for (const row of rows) {
    await target.query(
      `select setval($1, coalesce((select max("${row.column}") from "${row.table}"), 0) + 1, false)`,
      [row.seq],
    );
  }
  console.log(`Resynchronised ${rows.length} sequences.`);
}

async function promoteOwner(target) {
  // The target role model requires exactly one 'owner'. Migration 005 turns
  // 'admin' into 'owner', but data copied AFTER 005 arrives with the legacy
  // 'admin' role, so apply the same promotion here (only when no owner yet).
  const { rows } = await target.query(`select count(*)::int as n from profiles where role = 'owner'`);
  if (rows[0].n > 0) {
    console.log("Owner already present on target — admin roles left as-is.");
    return;
  }
  const result = await target.query(
    `update profiles set role = 'owner'
     where id = (select id from profiles where role = 'admin' order by id limit 1)`,
  );
  console.log(result.rowCount ? "Promoted the legacy admin to owner." : "No admin account found to promote.");
}

async function main() {
  const source = connect(process.env.SOURCE_DATABASE_URL, "SOURCE_DATABASE_URL");
  const target = connect(process.env.TARGET_DATABASE_URL, "TARGET_DATABASE_URL");
  await source.connect();
  await target.connect();

  console.log(EXECUTE ? "MODE: EXECUTE (copying data)" : VERIFY_ONLY ? "MODE: VERIFY (counts only)" : "MODE: DRY RUN (no writes — pass --execute to copy)");
  console.log("");
  console.log("table                    source   target");
  console.log("-".repeat(44));
  for (const table of TABLES) {
    const [s, t] = await Promise.all([rowCount(source, table), rowCount(target, table)]);
    console.log(`${table.padEnd(24)} ${String(s ?? "—").padStart(6)}   ${String(t ?? "—").padStart(6)}`);
  }
  console.log("");

  if (EXECUTE) {
    for (const table of TABLES) {
      const result = await copyTable(source, target, table);
      if (!result.skipped) console.log(`  ${table}: inserted ${result.copied} of ${result.total} source rows (existing rows untouched)`);
    }
    await promoteOwner(target);
    await resyncSequences(target);
    console.log("");
    console.log("Post-copy verification:");
    for (const table of TABLES) {
      const [s, t] = await Promise.all([rowCount(source, table), rowCount(target, table)]);
      const flag = s !== null && t !== null && t < s ? "  <-- CHECK" : "";
      console.log(`${table.padEnd(24)} ${String(s ?? "—").padStart(6)}   ${String(t ?? "—").padStart(6)}${flag}`);
    }
    console.log("\nDone. The source database was not modified.");
  }

  await source.end();
  await target.end();
}

main().catch((error) => {
  console.error("Migration failed:", error.message);
  process.exit(1);
});
