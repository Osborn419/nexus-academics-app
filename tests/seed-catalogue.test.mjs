import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const scriptPath = join(root, "scripts/seed-catalogue.mjs");
const source = readFileSync(scriptPath, "utf8");

function plan() {
  const out = execFileSync(process.execPath, [scriptPath, "--json"], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: "" },
    encoding: "utf8",
  });
  return JSON.parse(out);
}

test("seed plan matches the verified authored inventory", () => {
  const { totals } = plan();
  assert.deepEqual(totals, {
    courses: 7,
    materials: 43,
    quizzes: 7,
    questions: 42,
    settings: 3,
    flashcards: 15,
    announcements: 1,
  });
});

test("seed plan preserves every course code and its material/question counts", () => {
  const { plan: rows } = plan();
  const codes = rows.map((row) => row.code).sort();
  assert.deepEqual(codes, [
    "DCIT 101",
    "DCIT 103",
    "DCIT 105",
    "ECON 101",
    "STAT 111",
    "UGRC 110",
    "UGRC 150",
  ]);
  for (const row of rows) {
    assert.equal(row.quizzes, 1, `${row.code} must keep exactly one revision test`);
    assert.equal(row.questions, 6, `${row.code} must keep all six questions`);
    if (row.code === "DCIT 103") assert.equal(row.materials, 7);
    else assert.equal(row.materials, 6);
  }
});

test("the seeder contains no destructive or mutating SQL", () => {
  const statements = source.split("`").filter((chunk) => /\b(INSERT INTO|DELETE FROM)\b/.test(chunk));
  for (const statement of statements) {
    assert.ok(
      !/\b(UPDATE|TRUNCATE|DROP|ALTER)\b/i.test(statement),
      `destructive SQL found: ${statement.slice(0, 90)}`,
    );
  }
  assert.ok(
    !/(^|\n)\s*(UPDATE|TRUNCATE|DROP|ALTER)\s/i.test(source),
    "no bare UPDATE/TRUNCATE/DROP/ALTER statements may exist",
  );
});

test("every INSERT is guarded against duplicates", () => {
  const inserts = source
    .split("`")
    .filter((chunk) => /\bINSERT INTO\b/.test(chunk));
  assert.ok(inserts.length >= 9, "expected at least nine insert templates");
  for (const insert of inserts) {
    assert.match(insert, /ON CONFLICT .* DO NOTHING|WHERE NOT EXISTS/);
  }
});

test("writes require explicit confirmation, and rollback deletes only manifest ids", () => {
  assert.match(source, /SEED_CONFIRM !== "yes"/, "execute/rollback must demand SEED_CONFIRM=yes");
  assert.match(source, /DELETE is only permitted in --rollback mode/, "DELETE must be fenced off");
  assert.match(source, /id = ANY\(\$1::int\[\]\)/, "rollback must be limited to recorded ids");
});
