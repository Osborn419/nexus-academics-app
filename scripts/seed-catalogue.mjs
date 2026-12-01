#!/usr/bin/env node
/**
 * CREATE-ONLY catalogue seeder for the University of Ghana academic platform.
 *
 * It seeds exactly the authored content in `scripts/seed-data/*.mjs` (seven
 * Level-100 courses, their weekly notes, revision tests, the 2026/2027 First
 * Semester calendar) into the university-wide schema.
 *
 * HARD RULES (enforced in code, see `assertCreateOnly`):
 *   1. INSERT-only for content. The script never runs UPDATE, TRUNCATE, DROP,
 *      ALTER or a DELETE, except in an explicit `--rollback` run that is
 *      limited to ids this script itself recorded in a manifest.
 *   2. Nothing is ever overwritten. Every statement is either
 *      `ON CONFLICT DO NOTHING` (tables with a natural unique key) or
 *      `INSERT ... SELECT ... WHERE NOT EXISTS` (tables without one).
 *   3. Duplicates cannot be created by re-running: existing rows are skipped
 *      and reported, never updated.
 *   4. All writes happen inside ONE transaction. Any error rolls back the lot.
 *   5. Questions are only attached to a quiz this run created — an existing
 *      quiz owned by an administrator is never touched.
 *
 * USAGE
 *   node scripts/seed-catalogue.mjs                 # offline plan, no DB contact
 *   node scripts/seed-catalogue.mjs --plan --json    # machine-readable plan
 *   DATABASE_URL=... node scripts/seed-catalogue.mjs --rehearse
 *        # connects, runs the whole seed, prints counts, then ROLLBACK.
 *        # Nothing is persisted — a real dry run against the live schema.
 *   SEED_CONFIRM=yes DATABASE_URL=... node scripts/seed-catalogue.mjs --execute
 *        # the only mode that writes. Requires the explicit confirmation var.
 *   SEED_CONFIRM=yes DATABASE_URL=... node scripts/seed-catalogue.mjs \
 *        --rollback=scripts/seed-runs/seed-<id>.json
 *        # removes ONLY the ids listed in that manifest, guarding dependants.
 *
 * OPTIONAL STAGES
 *   --with-structure adds course offerings + curriculum links. Off by default
 *   because those encode academic policy (which programme, which semester);
 *   every value it would write is derived from data that already exists in the
 *   database (see STRUCTURE_MAPPING below) and is listed in the plan output.
 */
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import dcit101 from "./seed-data/dcit101.mjs";
import dcit103 from "./seed-data/dcit103.mjs";
import dcit105 from "./seed-data/dcit105.mjs";
import econ101 from "./seed-data/econ101.mjs";
import stat111 from "./seed-data/stat111.mjs";
import ugrc150 from "./seed-data/ugrc150.mjs";
import ugrc110 from "./seed-data/ugrc110.mjs";

/* ------------------------------------------------------------------ config */

const PACKS = [dcit101, dcit103, dcit105, econ101, stat111, ugrc150, ugrc110];

/** Semester calendar — the single source of truth, same values as seed.mjs. */
const SEMESTER = {
  semester_start: "2026-10-26",
  semester_weeks: "13",
  semester_label: "First Semester · 2026/2027",
};

const ANNOUNCEMENT = {
  title: "Welcome to Nexus Academics",
  body:
    "Everything for our seven courses lives here. Create your free student account to sit exams, " +
    "track your progress and ask questions in the forum. Materials are open to everyone — the " +
    "forum, exams and assignments are for registered students.",
};

const FLASHCARDS = [
  ["DCIT 101", "1011 in decimal?", "11"],
  ["DCIT 101", "What does CPU stand for?", "Central Processing Unit"],
  ["DCIT 101", "Name the three flowchart decision diamond contents", "A condition with yes/no branches"],
  ["DCIT 103", "Ctrl + S does what?", "Save the document"],
  ["DCIT 103", "Where do you set a table of contents in Word?", "References tab"],
  ["DCIT 105", "|A ∪ B| = ?", "|A| + |B| − |A ∩ B|"],
  ["DCIT 105", "p → q is false only when…", "p is true and q is false"],
  ["STAT 111", "Mean of 4, 7, 7, 9, 13?", "8"],
  ["STAT 111", "What does n/2 mean in grouped-data median?", "Half the total frequency"],
  ["ECON 101", "Opportunity cost is…", "The next best alternative forgone"],
  ["ECON 101", "When demand increases, equilibrium price…", "Rises"],
  ["UGRC 150", "Valid + true premises = ?", "A sound argument"],
  ["UGRC 150", "Attacking the person instead of the argument is…", "Ad hominem"],
  ["UGRC 110", "An apostrophe after a plural s' shows…", "Possession by several owners"],
  ["UGRC 110", "The main idea sentence of a paragraph is called…", "The topic sentence"],
];

/**
 * Mapping into the university-wide structure. Every value here is derived from
 * rows that already exist in the target database — nothing is invented:
 *
 *   role            source
 *   -----------------------------------------------------------------------
 *   curriculum      1  — "2026/2027 intake", active, BSc Information Technology
 *   term            1  — 2026/2027 First Semester, starts 2026-10-26, 13 weeks
 *   level / credits 100 / 3 — course-code level convention, same defaults the
 *                             original schema uses (courses.level/credits)
 *   requirement     `track` field in each authored pack
 *                   core → compulsory, elective → elective
 *   level_rank      1  — the Level 100 programme level (rank 1) of programme 1
 *   semester        1  — the term is named "First Semester"
 *   offering        section A, campus Legon, status open (column defaults)
 */
const STRUCTURE_MAPPING = {
  curriculumId: 1,
  termId: 1,
  levelRank: 1,
  semester: 1,
  sectionLabel: "A",
  campus: "Legon",
  requirementFor(track) {
    return track === "core" ? "compulsory" : "elective";
  },
};

/* -------------------------------------------------------------- utilities */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A realistic "posted" time inside the material's week (never in the future). */
function postedAt(week, offsetHours) {
  const start = Date.parse(`${SEMESTER.semester_start}T00:00:00Z`);
  const when = start + (Math.max(week, 1) - 1) * 7 * DAY + (8 + offsetHours) * HOUR;
  return new Date(Math.min(when, Date.now()));
}

function validateQuestion(question, label) {
  if (question.type === "single" && !question.options.includes(question.correct)) {
    throw new Error(`${label}: correct answer "${question.correct}" is not one of the options`);
  }
  if (question.type === "multiple") {
    const missing = question.correct.filter((item) => !question.options.includes(item));
    if (missing.length) throw new Error(`${label}: ${missing.join(", ")} not in options`);
  }
  if (question.type === "boolean" && typeof question.correct !== "boolean") {
    throw new Error(`${label}: true/false questions need a boolean answer`);
  }
}

const ALLOWED_VERBS = /^(insert|select|with|set|begin|commit|rollback|delete)\b/i;
const FORBIDDEN = /\b(update|truncate|drop|alter|grant|revoke|copy\s+\w+\s+to)\b/i;

/**
 * Refuse to send anything that could mutate existing rows. `deleteAllowed` is
 * only true for a `--rollback` run, and even then the statement must carry the
 * id allowlist that the manifest recorded.
 */
function makeClient(deleteAllowed) {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    statement_timeout: 300_000,
  });
  const journal = [];
  return {
    client,
    journal,
    async query(text, params) {
      const head = text.trim();
      if (!ALLOWED_VERBS.test(head)) throw new Error(`Blocked statement (verb): ${head.slice(0, 80)}`);
      if (FORBIDDEN.test(head)) throw new Error(`Blocked statement (forbidden keyword): ${head.slice(0, 80)}`);
      if (head.toLowerCase().startsWith("delete") && !deleteAllowed) {
        throw new Error("DELETE is only permitted in --rollback mode.");
      }
      journal.push({ text: head.replace(/\s+/g, " ").slice(0, 120), rows: undefined });
      const result = await client.query(text, params);
      journal[journal.length - 1].rows = result.rowCount;
      return result;
    },
  };
}

/* ------------------------------------------------------------------ stages */

function buildContentPlan() {
  const plan = { courses: [], materials: [], quizzes: [], questions: [], settings: [], flashcards: [], announcements: 0 };
  PACKS.forEach((pack, index) => {
    const course = pack.course;
    plan.courses.push({
      code: course.code,
      title: course.title,
      summary: course.summary,
      description: course.description,
      track: course.track,
      level: course.level ?? 100,
      credits: course.credits ?? 3,
      accent: course.accent,
      icon: course.icon ?? "book-open",
      position: index + 1,
    });

    pack.materials.forEach((material, materialIndex) => {
      const week = material.week ?? null;
      plan.materials.push({
        courseCode: course.code,
        title: material.title,
        description: material.description,
        kind: material.kind,
        week,
        url: material.url ?? null,
        content: material.content ?? null,
        sizeBytes: material.content ? Buffer.byteLength(material.content) : 0,
        postedBy: "Study group",
        createdAt: postedAt(week ?? 1, index + materialIndex * 0.25),
        // access is left to the column default ('public'), matching the
        // published announcement that materials are open to everyone.
      });
    });

    if (pack.quiz) {
      pack.quiz.questions.forEach((q, i) => validateQuestion(q, `${course.code} Q${i + 1}`));
      plan.quizzes.push({
        courseCode: course.code,
        title: pack.quiz.title,
        description: pack.quiz.description,
        week: pack.quiz.week ?? null,
        mode: pack.quiz.mode ?? "practice",
        timeLimitMinutes: pack.quiz.time ?? 15,
        createdAt: postedAt(pack.quiz.week ?? 1, 30 + index),
        questions: pack.quiz.questions.map((q, i) => ({
          position: i,
          prompt: q.prompt,
          type: q.type,
          options: q.options ?? [],
          correct: q.correct,
          explanation: q.explanation ?? "",
          points: q.points ?? 1,
        })),
      });
    }
  });

  for (const [key, value] of Object.entries(SEMESTER)) plan.settings.push({ key, value });
  plan.announcements = 1;
  plan.flashcards = FLASHCARDS.map(([code, front, back]) => ({ courseCode: code, front, back }));
  plan.questions = plan.quizzes.reduce((n, quiz) => n + quiz.questions.length, 0);
  return plan;
}

function summarise(plan) {
  const byCode = new Map(plan.courses.map((c) => [c.code, { ...c, materials: 0, quizzes: 0, questions: 0 }]));
  plan.materials.forEach((m) => byCode.get(m.courseCode).materials += 1);
  plan.quizzes.forEach((q) => {
    byCode.get(q.courseCode).quizzes += 1;
    byCode.get(q.courseCode).questions += q.questions.length;
  });
  return [...byCode.values()];
}

function printPlan(plan) {
  const rows = summarise(plan);
  console.log("\n=== CREATE-ONLY SEED PLAN — nothing is written in this mode ===\n");
  console.log("Course                                   Track     Mats  Quizzes  Qs  Pts");
  for (const row of rows) {
    const points = plan.quizzes.find((q) => q.courseCode === row.code).questions.reduce((n, q) => n + q.points, 0);
    console.log(
      row.code.padEnd(40) +
        row.track.padEnd(10) +
        String(row.materials).padStart(4) +
        String(row.quizzes).padStart(9) +
        String(row.questions).padStart(4) +
        String(points).padStart(5),
    );
  }
  const totalPoints = plan.quizzes.reduce((n, q) => n + q.questions.reduce((m, x) => m + x.points, 0), 0);
  const bytes = plan.materials.reduce((n, m) => n + m.sizeBytes, 0);
  console.log(
    `\nTOTAL: ${plan.courses.length} courses · ${plan.materials.length} materials · ${plan.quizzes.length} quizzes · ` +
      `${plan.questions} questions · ${totalPoints} points · ${(bytes / 1024).toFixed(1)} KB authored notes`,
  );
  console.log(`       ${plan.settings.length} settings · ${plan.announcements} announcement · ${plan.flashcards.length} flashcards`);
  console.log("\nDuplicate prevention keys (nothing else is ever matched):");
  console.log("  courses            ON CONFLICT (code) DO NOTHING");
  console.log("  materials          WHERE NOT EXISTS (course_id, title)");
  console.log("  quizzes            WHERE NOT EXISTS (course_id, title)");
  console.log("  questions          WHERE NOT EXISTS (quiz_id, position) — only in quizzes this run created");
  console.log("  settings           ON CONFLICT (key) DO NOTHING");
  console.log("  announcements      WHERE NOT EXISTS (title)");
  console.log("  flashcards         WHERE NOT EXISTS (course_id, front)");
  console.log("  course_offerings   WHERE NOT EXISTS (course_id, term_id, section_label, campus)");
  console.log("  curriculum_reqs    WHERE NOT EXISTS (curriculum_id, course_id)");
}

/* --------------------------------------------------------------- DB stages */

async function seedContent(db, plan, manifest) {
  const courseIds = new Map();

  for (const course of plan.courses) {
    const res = await db.query(
      `INSERT INTO courses (code, title, summary, description, track, level, credits, accent, icon, position)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (code) DO NOTHING
       RETURNING id`,
      [course.code, course.title, course.summary, course.description, course.track, course.level,
       course.credits, course.accent, course.icon, course.position],
    );
    if (res.rows[0]) {
      courseIds.set(course.code, res.rows[0].id);
      manifest.inserted.courses.push({ id: res.rows[0].id, code: course.code });
    } else {
      const existing = await db.query(`SELECT id FROM courses WHERE code = $1`, [course.code]);
      courseIds.set(course.code, existing.rows[0].id);
      manifest.skipped.push(`course ${course.code} (already present)`);
    }
  }

  for (const material of plan.materials) {
    const courseId = courseIds.get(material.courseCode);
    const res = await db.query(
      `INSERT INTO materials (course_id, title, description, kind, week, url, content, size_bytes, posted_by, created_at, published)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE
       WHERE NOT EXISTS (SELECT 1 FROM materials WHERE course_id = $1 AND title = $2)
       RETURNING id`,
      [courseId, material.title, material.description, material.kind, material.week, material.url,
       material.content, material.sizeBytes, material.postedBy, material.createdAt],
    );
    if (res.rows[0]) manifest.inserted.materials.push({ id: res.rows[0].id, key: `${material.courseCode} · ${material.title}` });
    else manifest.skipped.push(`material ${material.courseCode} · ${material.title}`);
  }

  for (const quiz of plan.quizzes) {
    const courseId = courseIds.get(quiz.courseCode);
    const res = await db.query(
      `INSERT INTO quizzes (course_id, title, description, week, mode, time_limit_minutes, published, created_at)
       SELECT $1,$2,$3,$4,$5,$6,TRUE,$7
       WHERE NOT EXISTS (SELECT 1 FROM quizzes WHERE course_id = $1 AND title = $2)
       RETURNING id`,
      [courseId, quiz.title, quiz.description, quiz.week, quiz.mode, quiz.timeLimitMinutes, quiz.createdAt],
    );

    if (!res.rows[0]) {
      manifest.skipped.push(`quiz ${quiz.courseCode} · ${quiz.title} (exists — its questions are left untouched)`);
      continue;
    }
    const quizId = res.rows[0].id;
    manifest.inserted.quizzes.push({ id: quizId, key: `${quiz.courseCode} · ${quiz.title}`, created: true });

    for (const question of quiz.questions) {
      const q = await db.query(
        `INSERT INTO questions (quiz_id, prompt, type, options, correct, explanation, points, position)
         SELECT $1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8
         WHERE NOT EXISTS (SELECT 1 FROM questions WHERE quiz_id = $1 AND position = $8)
         RETURNING id`,
        [quizId, question.prompt, question.type, JSON.stringify(question.options),
         JSON.stringify(question.correct), question.explanation, question.points, question.position],
      );
      if (q.rows[0]) manifest.inserted.questions.push({ id: q.rows[0].id, quizId, position: question.position });
    }
  }

  for (const setting of plan.settings) {
    const res = await db.query(
      `INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING RETURNING key`,
      [setting.key, setting.value],
    );
    if (res.rows[0]) manifest.inserted.settings.push(setting.key);
    else manifest.skipped.push(`setting ${setting.key} (already set — left unchanged)`);
  }

  const ann = await db.query(
    `INSERT INTO announcements (title, body)
     SELECT $1,$2 WHERE NOT EXISTS (SELECT 1 FROM announcements WHERE title = $1)
     RETURNING id`,
    [ANNOUNCEMENT.title, ANNOUNCEMENT.body],
  );
  if (ann.rows[0]) manifest.inserted.announcements.push(ann.rows[0].id);
  else manifest.skipped.push(`announcement "${ANNOUNCEMENT.title}"`);

  for (const card of plan.flashcards) {
    const courseId = courseIds.get(card.courseCode);
    const res = await db.query(
      `INSERT INTO flashcards (course_id, front, back)
       SELECT $1,$2,$3 WHERE NOT EXISTS (SELECT 1 FROM flashcards WHERE course_id = $1 AND front = $2)
       RETURNING id`,
      [courseId, card.front, card.back],
    );
    if (res.rows[0]) manifest.inserted.flashcards.push(res.rows[0].id);
    else manifest.skipped.push(`flashcard ${card.courseCode} · ${card.front}`);
  }

  manifest.courseIds = Object.fromEntries(courseIds);
}

async function seedStructure(db, plan, manifest) {
  const courseIds = manifest.courseIds ?? {};
  for (const course of plan.courses) {
    const courseId = courseIds[course.code];
    if (!courseId) throw new Error(`Course ${course.code} has no id — run the content stage first.`);

    const offering = await db.query(
      `INSERT INTO course_offerings (course_id, term_id, section_label, campus, status)
       SELECT $1,$2,$3,$4,'open'
       WHERE NOT EXISTS (
         SELECT 1 FROM course_offerings
         WHERE course_id = $1 AND term_id = $2 AND section_label = $3 AND campus = $4
       )
       RETURNING id`,
      [courseId, STRUCTURE_MAPPING.termId, STRUCTURE_MAPPING.sectionLabel, STRUCTURE_MAPPING.campus],
    );
    if (offering.rows[0]) manifest.inserted.offerings.push({ id: offering.rows[0].id, code: course.code });
    else manifest.skipped.push(`offering ${course.code} (already present)`);

    const requirement = STRUCTURE_MAPPING.requirementFor(course.track);
    const link = await db.query(
      `INSERT INTO curriculum_requirements (curriculum_id, course_id, requirement, level_rank, semester)
       SELECT $1,$2,$3,$4,$5
       WHERE NOT EXISTS (SELECT 1 FROM curriculum_requirements WHERE curriculum_id = $1 AND course_id = $2)
       RETURNING id`,
      [STRUCTURE_MAPPING.curriculumId, courseId, requirement, STRUCTURE_MAPPING.levelRank, STRUCTURE_MAPPING.semester],
    );
    if (link.rows[0]) manifest.inserted.requirements.push({ id: link.rows[0].id, code: course.code, requirement });
    else manifest.skipped.push(`curriculum link ${course.code} (already present)`);
  }
}

/* ---------------------------------------------------------------- rollback */

async function rollback(manifestPath) {
  if (process.env.SEED_CONFIRM !== "yes") {
    throw new Error("Rollback needs SEED_CONFIRM=yes (it deletes the rows this seed created).");
  }
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!manifest.runId || !manifest.inserted) throw new Error("Not a seed manifest.");
  const db = makeClient(true);
  await db.client.connect();
  const removed = {};
  try {
    await db.query("BEGIN");
    const ids = (list) => list.map((row) => (typeof row === "number" ? row : row.id));

    // Reverse FK order, each guarded so a row that has since gained dependants
    // (attempts, bookmarks, enrolments, licences) is left alone and reported.
    const steps = [
      ["questions", ids(manifest.inserted.questions), "NOT EXISTS (SELECT 1 FROM attempts a WHERE a.quiz_id = questions.quiz_id)"],
      ["quizzes", ids(manifest.inserted.quizzes), "NOT EXISTS (SELECT 1 FROM attempts a WHERE a.quiz_id = quizzes.id)"],
      ["materials", ids(manifest.inserted.materials), "NOT EXISTS (SELECT 1 FROM bookmarks b WHERE b.material_id = materials.id) AND NOT EXISTS (SELECT 1 FROM material_licenses l WHERE l.material_id = materials.id)"],
      ["flashcards", ids(manifest.inserted.flashcards), "TRUE"],
      ["requirements", ids(manifest.inserted.requirements ?? []), "TRUE"],
      ["offerings", ids(manifest.inserted.offerings ?? []), "NOT EXISTS (SELECT 1 FROM offering_enrolments e WHERE e.offering_id = course_offerings.id)"],
      ["courses", ids(manifest.inserted.courses), null],
      ["announcements", ids(manifest.inserted.announcements), "TRUE"],
    ];

    for (const [label, idList, guard] of steps) {
      if (!idList.length) continue;
      const table = {
        questions: "questions",
        quizzes: "quizzes",
        materials: "materials",
        flashcards: "flashcards",
        requirements: "curriculum_requirements",
        offerings: "course_offerings",
        courses: "courses",
        announcements: "announcements",
      }[label];

      if (label === "courses") {
        // A course may only go if nothing still points at it.
        const res = await db.query(
          `DELETE FROM courses c
           WHERE c.id = ANY($1::int[])
             AND NOT EXISTS (SELECT 1 FROM materials m WHERE m.course_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM quizzes z WHERE z.course_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM course_offerings o WHERE o.course_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM curriculum_requirements r WHERE r.course_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM flashcards f WHERE f.course_id = c.id)
           RETURNING c.id`,
          [idList],
        );
        removed[label] = res.rowCount;
        continue;
      }

      const res = await db.query(
        `DELETE FROM ${table} WHERE id = ANY($1::int[]) AND (${guard}) RETURNING id`,
        [idList],
      );
      removed[label] = res.rowCount;
    }

    // Settings: only the exact keys this run introduced, and only if the value
    // is still exactly what we wrote (an administrator's edit wins).
    const settings = manifest.inserted.settings ?? [];
    if (settings.length) {
      const res = await db.query(
        `DELETE FROM settings s WHERE s.key = ANY($1::text[])
           AND s.value = ANY($2::text[]) RETURNING s.key`,
        [settings, settings.map((key) => manifest.settingsValues?.[key] ?? "")],
      );
      removed.settings = res.rowCount;
    }

    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.client.end();
  }
  console.log("Rollback complete. Rows removed:", removed);
  return removed;
}

/* -------------------------------------------------------------------- main */

function parseArgs(argv) {
  const mode = argv.includes("--rollback")
    ? "rollback"
    : argv.includes("--execute")
      ? "execute"
      : argv.includes("--rehearse")
        ? "rehearse"
        : "plan";
  const rollbackArg = argv.find((a) => a.startsWith("--rollback="));
  return {
    mode,
    withStructure: argv.includes("--with-structure"),
    json: argv.includes("--json"),
    rollbackPath: rollbackArg ? rollbackArg.split("=")[1] : null,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const plan = buildContentPlan();

  if (args.mode === "rollback") {
    if (!args.rollbackPath) throw new Error("Usage: --rollback=scripts/seed-runs/seed-<id>.json");
    await rollback(args.rollbackPath);
    return;
  }

  if (args.mode === "plan" || !process.env.DATABASE_URL) {
    if (args.json) {
      console.log(JSON.stringify({ plan: summarise(plan), totals: {
        courses: plan.courses.length, materials: plan.materials.length, quizzes: plan.quizzes.length,
        questions: plan.questions, settings: plan.settings.length, flashcards: plan.flashcards.length,
        announcements: plan.announcements,
      }, structure: args.withStructure ? STRUCTURE_MAPPING : null }, null, 2));
      return;
    }
    printPlan(plan);
    if (args.withStructure) {
      console.log("\nSTRUCTURE STAGE (--with-structure) would also create:");
      console.log(`  ${plan.courses.length} course_offerings  → term_id ${STRUCTURE_MAPPING.termId} (2026/2027 First Semester), section ${STRUCTURE_MAPPING.sectionLabel}, campus ${STRUCTURE_MAPPING.campus}`);
      console.log(`  ${plan.courses.length} curriculum_requirements → curriculum ${STRUCTURE_MAPPING.curriculumId} (2026/2027 intake), level_rank ${STRUCTURE_MAPPING.levelRank}, semester ${STRUCTURE_MAPPING.semester}`);
      for (const course of plan.courses) {
        console.log(`     ${course.code.padEnd(10)} ${STRUCTURE_MAPPING.requirementFor(course.track)} (from track "${course.track}")`);
      }
    }
    if (!process.env.DATABASE_URL && args.mode !== "plan") {
      console.log("\nNo DATABASE_URL set — showing the plan instead. Nothing was written.");
    }
    return;
  }

  if (args.mode === "execute" && process.env.SEED_CONFIRM !== "yes") {
    throw new Error(
      "Refusing to write. Re-run with SEED_CONFIRM=yes once this plan has been approved. " +
        "Use --rehearse for a real dry run that rolls back.",
    );
  }

  const db = makeClient(false);
  await db.client.connect();

  const manifest = {
    runId: randomUUID(),
    startedAt: new Date().toISOString(),
    mode: args.mode,
    stages: args.withStructure ? ["content", "structure"] : ["content"],
    inserted: { courses: [], materials: [], quizzes: [], questions: [], settings: [], flashcards: [], announcements: [], offerings: [], requirements: [] },
    skipped: [],
    database: null,
  };

  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL statement_timeout = '5min'");

    const ident = await db.query("SELECT current_database() AS db, current_user AS role");
    manifest.database = ident.rows[0];

    await seedContent(db, plan, manifest);
    if (args.withStructure) await seedStructure(db, plan, manifest);

    const counts = await db.query(
      `SELECT 'courses' t, count(*)::int n FROM courses
       UNION ALL SELECT 'materials', count(*)::int FROM materials
       UNION ALL SELECT 'quizzes', count(*)::int FROM quizzes
       UNION ALL SELECT 'questions', count(*)::int FROM questions
       UNION ALL SELECT 'flashcards', count(*)::int FROM flashcards
       UNION ALL SELECT 'settings', count(*)::int FROM settings
       UNION ALL SELECT 'announcements', count(*)::int FROM announcements
       UNION ALL SELECT 'course_offerings', count(*)::int FROM course_offerings
       UNION ALL SELECT 'curriculum_requirements', count(*)::int FROM curriculum_requirements
       ORDER BY 1`,
    );

    if (args.mode === "rehearse") {
      await db.query("ROLLBACK");
      console.log("\n=== REHEARSAL — transaction rolled back, nothing persisted ===");
      console.log("Would insert:", {
        courses: manifest.inserted.courses.length,
        materials: manifest.inserted.materials.length,
        quizzes: manifest.inserted.quizzes.length,
        questions: manifest.inserted.questions.length,
        settings: manifest.inserted.settings.length,
        flashcards: manifest.inserted.flashcards.length,
        announcements: manifest.inserted.announcements.length,
        offerings: manifest.inserted.offerings.length,
        requirements: manifest.inserted.requirements.length,
      });
      console.log("Skipped (already present):", manifest.skipped.length);
      console.log("Table counts inside the transaction:", counts.rows);
      return;
    }

    await db.query("COMMIT");

    manifest.settingsValues = Object.fromEntries(plan.settings.map((s) => [s.key, s.value]));
    manifest.finishedAt = new Date().toISOString();
    manifest.tableCounts = Object.fromEntries(counts.rows.map((r) => [r.t, r.n]));

    const dir = join(process.cwd(), "scripts", "seed-runs");
    await mkdir(dir, { recursive: true });
    const file = join(dir, `seed-${manifest.runId}.json`);
    await writeFile(file, JSON.stringify(manifest, null, 2));

    console.log("\n=== SEEDED (create-only) ===");
    console.log(manifest.tableCounts);
    console.log("Skipped:", manifest.skipped.length ? manifest.skipped : "none");
    console.log(`Rollback manifest: ${file}`);
    console.log(`Undo with: SEED_CONFIRM=yes node scripts/seed-catalogue.mjs --rollback=${file}`);
  } catch (error) {
    try {
      await db.query("ROLLBACK");
    } catch {}
    throw error;
  } finally {
    await db.client.end();
  }
}

main().catch((error) => {
  console.error(`Seed aborted: ${error.message}`);
  process.exit(1);
});
