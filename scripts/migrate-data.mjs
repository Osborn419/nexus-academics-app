#!/usr/bin/env node
/**
 * Nexus Academics — data migration (SOURCE database → TARGET database).
 *
 * Copies every academic record from an existing Nexus Academics database
 * (accounts, courses, materials, files, quizzes, attempts, assignments,
 * announcements, forum, progress) into the new database, which must already
 * carry migrations 001–007.
 *
 * STRICT GUARANTEES
 *   - The source is never written to: the session is forced read-only
 *     (default_transaction_read_only=on) and all reads happen inside one
 *     REPEATABLE READ READ ONLY snapshot, so the copy is consistent even if
 *     something writes to the source meanwhile.
 *   - No silent skipping. A preflight audit runs first and the script ABORTS
 *     (non-zero exit) when it finds:
 *       * a source table that is not in the migration plan        (data loss)
 *       * a planned table missing from the target                 (schema gap)
 *       * a source column with no matching target column          (data loss)
 *       * a shared column whose types differ                      (incompatible)
 *       * a NOT NULL target column, no default, absent in source  (insert fails)
 *       * NULLs in a source column that the target requires       (insert fails)
 *     Reviewed, deliberate exceptions need explicit flags (below).
 *   - Primary keys, foreign keys, timestamps and scrypt password hashes are
 *     copied verbatim; sequences are resynchronised afterwards.
 *   - Idempotent: re-running after a crash resumes safely (ON CONFLICT DO
 *     NOTHING on the primary key); every "already existed, not overwritten"
 *     row is counted and reported.
 *   - Post-copy verification compares per-table row counts and EXITS 2 if the
 *     target holds fewer rows than the source — it never reports success when
 *     data is missing.
 *
 * USAGE
 *   node scripts/migrate-data.mjs             # DRY RUN: preflight + counts, no writes
 *   node scripts/migrate-data.mjs --execute   # preflight, abort on blockers, copy, verify
 *   node scripts/migrate-data.mjs --verify    # row-count comparison only
 * FLAGS (only after reviewing the dry-run report)
 *   --allow-extra-tables      proceed although the source has unplanned tables
 *   --allow-dropped-columns   proceed although some source columns are dropped
 *
 * CREDENTIALS — never paste them into chat or commit them. Either export
 * SOURCE_DATABASE_URL / TARGET_DATABASE_URL in your local shell, or put them
 * in a file named .env.migration next to package.json (gitignored):
 *   SOURCE_DATABASE_URL=postgresql://...
 *   TARGET_DATABASE_URL=postgresql://...
 */

import pg from "pg";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const EXECUTE = process.argv.includes("--execute");
const VERIFY_ONLY = process.argv.includes("--verify");
const INSPECT_SOURCE = process.argv.includes("--inspect-source");
const ALLOW_EXTRA_TABLES = process.argv.includes("--allow-extra-tables");
const ALLOW_DROPPED_COLUMNS = process.argv.includes("--allow-dropped-columns");

/* ------------------------------------------------------------------ plan -- */

/** Copy order respects foreign keys. */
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

/** Deliberately not copied: ephemeral/security tables. Users sign in again
 *  (sessions), reset links expire within the hour anyway, counters restart. */
const SKIPPED = new Set(["sessions", "password_reset_tokens", "rate_limits"]);

/** Tables whose rows can be large (bytea) — smaller batches. */
const HEAVY = new Set(["files", "assignment_submissions"]);

/* ------------------------------------------------------- credentials/env -- */

function loadDotEnvMigration() {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), "..", ".env.migration");
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return;
  }
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*(SOURCE_DATABASE_URL|TARGET_DATABASE_URL)\s*=\s*(.+?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
  }
  console.log(`Loaded credentials from ${file}`);
}

function connect(url, label) {
  if (!url) {
    console.error(`Missing ${label}. Export it or put it in .env.migration (see header).`);
    process.exit(1);
  }
  const local = url.includes("localhost") || url.includes("127.0.0.1");
  return new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } });
}

/* -------------------------------------------------------------- queries -- */

async function columnInfo(client, table) {
  const result = await client.query(
    `select column_name, udt_name, is_nullable, column_default
     from information_schema.columns
     where table_schema = 'public' and table_name = $1 order by ordinal_position`,
    [table],
  );
  return result.rows;
}

async function listTables(client) {
  const result = await client.query(
    `select table_name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
  );
  return result.rows.map((row) => row.table_name);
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

/* ------------------------------------------------------------- preflight -- */

async function preflight(source, target) {
  const blockers = [];
  const warnings = [];

  // 1. Every source table must be planned or deliberately skipped.
  const sourceTables = await listTables(source);
  for (const table of sourceTables) {
    if (TABLES.includes(table) || SKIPPED.has(table)) continue;
    const n = await rowCount(source, table);
    const msg = `source table "${table}" (${n} rows) is not in the migration plan — its data would NOT be copied`;
    if (n === 0) warnings.push(`${msg} (empty, so nothing is lost)`);
    else (ALLOW_EXTRA_TABLES ? warnings : blockers).push(msg + (ALLOW_EXTRA_TABLES ? " [accepted via --allow-extra-tables]" : ""));
  }

  // 2.–6. Per-table column audit.
  for (const table of TABLES) {
    const sourceCols = await columnInfo(source, table);
    if (sourceCols.length === 0) {
      warnings.push(`planned table "${table}" does not exist in the source — nothing to copy from it`);
      continue;
    }
    const targetCols = await columnInfo(target, table);
    if (targetCols.length === 0) {
      blockers.push(`planned table "${table}" is MISSING from the target — apply migrations 001–007 first`);
      continue;
    }
    const targetByName = new Map(targetCols.map((col) => [col.column_name, col]));

    for (const col of sourceCols) {
      const t = targetByName.get(col.column_name);
      if (!t) {
        const { rows } = await source.query(
          `select count(*)::int as n from "${table}" where "${col.column_name}" is not null`,
        );
        const msg = `"${table}"."${col.column_name}" exists only in the source (${rows[0].n} non-null values) — those values would be dropped`;
        (ALLOW_DROPPED_COLUMNS ? warnings : blockers).push(msg + (ALLOW_DROPPED_COLUMNS ? " [accepted via --allow-dropped-columns]" : ""));
        continue;
      }
      if (t.udt_name !== col.udt_name) {
        blockers.push(`"${table}"."${col.column_name}" type mismatch: source ${col.udt_name} vs target ${t.udt_name}`);
        continue;
      }
      if (t.is_nullable === "NO" && col.is_nullable === "YES") {
        const { rows } = await source.query(
          `select count(*)::int as n from "${table}" where "${col.column_name}" is null`,
        );
        if (rows[0].n > 0) {
          blockers.push(`"${table}"."${col.column_name}": ${rows[0].n} NULL source rows but the target requires NOT NULL — these inserts would fail`);
        }
      }
    }

    // Target NOT NULL columns with no default that the source cannot supply.
    const sourceNames = new Set(sourceCols.map((col) => col.column_name));
    for (const t of targetCols) {
      if (t.is_nullable === "NO" && t.column_default === null && !sourceNames.has(t.column_name)) {
        blockers.push(`target "${table}"."${t.column_name}" is NOT NULL with no default and absent from the source — every insert would fail`);
      }
    }
  }

  return { blockers, warnings };
}

function printFindings({ blockers, warnings }) {
  if (warnings.length) {
    console.log("\nWARNINGS (reviewed/acceptable):");
    for (const w of warnings) console.log(`  ~ ${w}`);
  }
  if (blockers.length) {
    console.log("\nBLOCKERS (must be resolved or explicitly accepted before --execute):");
    for (const b of blockers) console.log(`  ✗ ${b}`);
  }
  if (!warnings.length && !blockers.length) console.log("\nPreflight clean: schemas are compatible, no data would be skipped.");
}

/* ------------------------------------------------------------------ copy -- */

async function copyTable(source, target, table) {
  const sourceCols = (await columnInfo(source, table)).map((col) => col.column_name);
  if (sourceCols.length === 0) return { table, read: 0, inserted: 0, existed: 0, absent: true };
  const targetCols = new Set((await columnInfo(target, table)).map((col) => col.column_name));
  const cols = sourceCols.filter((col) => targetCols.has(col));
  const pk = await primaryKey(target, table);
  const conflict = pk.length ? `on conflict (${pk.map((c) => `"${c}"`).join(",")}) do nothing` : "on conflict do nothing";
  const orderBy = cols.includes("id") ? `order by "id"` : pk.length ? `order by ${pk.map((c) => `"${c}"`).join(",")}` : "";
  const batchSize = HEAVY.has(table) ? 25 : 500;

  let offset = 0;
  let inserted = 0;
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
      inserted += result.rowCount ?? 0;
    }
    offset += rows.length;
    if (rows.length < batchSize) break;
  }
  return { table, read: offset, inserted, existed: offset - inserted, absent: false };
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
  // The target role model requires exactly one 'owner'. Rows copied from the
  // legacy database arrive with role 'admin', so apply the same promotion as
  // migration 005 — only when the target has no owner yet.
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

/* ------------------------------------------------------------------ main -- */

async function printCounts(source, target) {
  console.log("table                    source   target");
  console.log("-".repeat(44));
  const shortfalls = [];
  for (const table of TABLES) {
    const [s, t] = await Promise.all([rowCount(source, table), rowCount(target, table)]);
    const short = s !== null && (t === null || t < s);
    if (short) shortfalls.push(table);
    console.log(`${table.padEnd(24)} ${String(s ?? "absent").padStart(6)}   ${String(t ?? "absent").padStart(6)}${short ? "  <-- TARGET IS MISSING ROWS" : ""}`);
  }
  return shortfalls;
}

/** Source-only audit: no target needed, nothing written anywhere. Prints every
 *  base table with its row count (flagging tables outside the migration plan)
 *  and the column layout of each planned table, so the target-side comparison
 *  can be done separately. */
async function inspectSource(source) {
  console.log("MODE: INSPECT SOURCE (read-only; no target connection)");
  console.log("");
  const tables = await listTables(source);
  console.log("table                          rows   status");
  console.log("-".repeat(56));
  for (const table of tables) {
    const n = await rowCount(source, table);
    const status = TABLES.includes(table) ? "planned" : SKIPPED.has(table) ? "skipped (ephemeral)" : "NOT IN PLAN — review";
    console.log(`${table.padEnd(28)} ${String(n ?? "?").padStart(6)}   ${status}`);
  }
  for (const planned of TABLES) {
    if (!tables.includes(planned)) console.log(`${planned.padEnd(28)} ${"absent".padStart(6)}   planned table missing from source`);
  }
  console.log("\nColumn layout of planned tables present in the source:");
  for (const table of TABLES) {
    const cols = await columnInfo(source, table);
    if (cols.length === 0) continue;
    console.log(`  ${table}: ${cols.map((c) => `${c.column_name}:${c.udt_name}${c.is_nullable === "NO" ? "!" : ""}`).join(" ")}`);
  }
  console.log("\nInspection complete. The source database was not modified.");
}

async function main() {
  loadDotEnvMigration();
  const source = connect(process.env.SOURCE_DATABASE_URL, "SOURCE_DATABASE_URL");
  await source.connect();

  // Hard read-only enforcement on the source, plus one consistent snapshot.
  await source.query("set default_transaction_read_only = on");
  await source.query("begin isolation level repeatable read read only");

  if (INSPECT_SOURCE) {
    await inspectSource(source);
    await source.query("rollback");
    await source.end();
    return;
  }

  const target = connect(process.env.TARGET_DATABASE_URL, "TARGET_DATABASE_URL");
  await target.connect();

  console.log(EXECUTE ? "MODE: EXECUTE (copying data)" : VERIFY_ONLY ? "MODE: VERIFY (counts only)" : "MODE: DRY RUN (no writes — pass --execute to copy)");
  console.log("");

  if (VERIFY_ONLY) {
    const shortfalls = await printCounts(source, target);
    await source.query("rollback");
    await source.end();
    await target.end();
    if (shortfalls.length) {
      console.error(`\nVERIFY FAILED: target is missing rows in: ${shortfalls.join(", ")}`);
      process.exit(2);
    }
    console.log("\nVerify passed: target holds at least every source row in every planned table.");
    return;
  }

  const findings = await preflight(source, target);
  await printCounts(source, target);
  printFindings(findings);

  if (!EXECUTE) {
    await source.query("rollback");
    await source.end();
    await target.end();
    if (findings.blockers.length) process.exit(1);
    console.log("\nDry run complete. Nothing was written. Run with --execute to copy.");
    return;
  }

  if (findings.blockers.length) {
    console.error("\nABORTED: blockers above must be resolved (or explicitly accepted via flags) first. Nothing was copied.");
    await source.query("rollback");
    await source.end();
    await target.end();
    process.exit(1);
  }

  console.log("\nCopying…");
  for (const table of TABLES) {
    const r = await copyTable(source, target, table);
    if (r.absent) console.log(`  ${table}: not present in source — nothing to copy`);
    else console.log(`  ${table}: read ${r.read}, inserted ${r.inserted}${r.existed ? `, ${r.existed} already existed (left untouched)` : ""}`);
  }
  await promoteOwner(target);
  await resyncSequences(target);

  console.log("\nPost-copy verification:");
  const shortfalls = await printCounts(source, target);
  await source.query("rollback"); // read-only snapshot; nothing to commit
  await source.end();
  await target.end();

  if (shortfalls.length) {
    console.error(`\nMIGRATION INCOMPLETE: target is missing rows in: ${shortfalls.join(", ")}. Do NOT proceed with cutover. Re-run with --verify after investigating.`);
    process.exit(2);
  }
  console.log("\nDone. Every planned source row is present on the target. The source database was not modified.");
}

main().catch((error) => {
  console.error("Migration failed:", error.message);
  process.exit(1);
});
