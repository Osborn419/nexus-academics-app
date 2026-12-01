import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  time,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/* ------------------------------------------------------------------- users */

export const profiles = pgTable("profiles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  role: text("role").notNull().default("student"), // 'student' | 'moderator' | 'admin' | 'owner'
  /** Academic identity — all nullable so accounts work without choosing a programme. */
  programmeId: integer("programme_id").references(() => programmes.id, { onDelete: "set null" }),
  curriculumId: integer("curriculum_id").references(() => curricula.id, { onDelete: "set null" }),
  levelRank: integer("level_rank"),
  entryYear: text("entry_year"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  onlyOneOwner: uniqueIndex("profiles_one_owner_idx").on(table.role).where(sql`${table.role} = 'owner'`),
}));

export const sessions = pgTable("sessions", {
  token: text("token").primaryKey(),
  profileId: integer("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const passwordResetTokens = pgTable("password_reset_tokens", {
  token: text("token").primaryKey(),
  profileId: integer("profile_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/* ----------------------------------------------------------------- courses */

export const courses = pgTable("courses", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  description: text("description").notNull().default(""),
  track: text("track").notNull().default("core"), // 'core' | 'elective'
  level: integer("level").notNull().default(100),
  credits: integer("credits").notNull().default(3),
  accent: text("accent").notNull().default("emerald"),
  icon: text("icon").notNull().default("book-open"),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const enrolments = pgTable(
  "enrolments",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uniqueEnrol: uniqueIndex("enrolments_unique").on(table.profileId, table.courseId),
  }),
);

export const courseProgress = pgTable(
  "course_progress",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    week: integer("week").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Used to detect offline/online conflicts during synchronisation. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uniqueProgress: uniqueIndex("progress_unique").on(
      table.profileId,
      table.courseId,
      table.week,
    ),
  }),
);

/* --------------------------------------------------------------- materials */

export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull().default("application/octet-stream"),
  sizeBytes: integer("size_bytes").notNull().default(0),
  /** 'db' keeps bytes in PostgreSQL; 'blob' stores them on Vercel Blob. */
  storage: text("storage").notNull().default("db"),
  publicUrl: text("public_url"),
  data: bytea("data"),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const materials = pgTable(
  "materials",
  {
    id: serial("id").primaryKey(),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    kind: text("kind").notNull().default("notes"),
    published: boolean("published").notNull().default(true),
    /** 'public' | 'member' | 'enrolled' | 'licensed' — see resolveAccess(). */
    access: text("access").notNull().default("public"),
    /** NULL = course-level resource shared by every offering of the course. */
    offeringId: integer("offering_id").references(() => courseOfferings.id, { onDelete: "set null" }),
    week: integer("week"),
    fileId: integer("file_id").references(() => files.id, { onDelete: "set null" }),
    url: text("url"),
    content: text("content"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    durationMinutes: integer("duration_minutes"),
    postedBy: text("posted_by").notNull().default("Nexus Academics"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courseIdx: index("materials_course_idx").on(table.courseId),
    weekIdx: index("materials_week_idx").on(table.week),
  }),
);

export const bookmarks = pgTable(
  "bookmarks",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    materialId: integer("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Used to detect offline/online conflicts during synchronisation. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uniqueBookmark: uniqueIndex("bookmarks_unique").on(table.profileId, table.materialId),
  }),
);

/* ------------------------------------------------------------ examinations */

export const quizzes = pgTable(
  "quizzes",
  {
    id: serial("id").primaryKey(),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    week: integer("week"),
    /** NULL = course-level quiz shared by every offering of the course. */
    offeringId: integer("offering_id").references(() => courseOfferings.id, { onDelete: "set null" }),
    mode: text("mode").notNull().default("practice"), // 'practice' | 'exam'
    timeLimitMinutes: integer("time_limit_minutes").notNull().default(15),
    published: boolean("published").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courseIdx: index("quizzes_course_idx").on(table.courseId),
  }),
);

export const questions = pgTable(
  "questions",
  {
    id: serial("id").primaryKey(),
    quizId: integer("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    prompt: text("prompt").notNull(),
    type: text("type").notNull().default("single"),
    options: jsonb("options").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    correct: jsonb("correct")
      .$type<string | string[] | boolean>()
      .notNull()
      .default(sql`'""'::jsonb`),
    explanation: text("explanation").notNull().default(""),
    points: integer("points").notNull().default(1),
    position: integer("position").notNull().default(0),
  },
  (table) => ({
    quizIdx: index("questions_quiz_idx").on(table.quizId),
  }),
);

export const attempts = pgTable(
  "attempts",
  {
    id: serial("id").primaryKey(),
    quizId: integer("quiz_id")
      .notNull()
      .references(() => quizzes.id, { onDelete: "cascade" }),
    profileId: integer("profile_id").references(() => profiles.id, { onDelete: "set null" }),
    studentName: text("student_name").notNull(),
    studentEmail: text("student_email").notNull().default(""),
    track: text("track").notNull().default(""),
    score: integer("score").notNull().default(0),
    maxScore: integer("max_score").notNull().default(0),
    answers: jsonb("answers")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    results: jsonb("results")
      .$type<Record<string, boolean>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    durationSeconds: integer("duration_seconds").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    quizIdx: index("attempts_quiz_idx").on(table.quizId),
    profileIdx: index("attempts_profile_idx").on(table.profileId),
  }),
);

/* ------------------------------------------------------------------ forum */

export const forumThreads = pgTable(
  "forum_threads",
  {
    id: serial("id").primaryKey(),
    courseId: integer("course_id").references(() => courses.id, { onDelete: "set null" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    /** NULL = course-level thread shared by every offering of the course. */
    offeringId: integer("offering_id").references(() => courseOfferings.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courseIdx: index("threads_course_idx").on(table.courseId),
  }),
);

export const forumReplies = pgTable(
  "forum_replies",
  {
    id: serial("id").primaryKey(),
    threadId: integer("thread_id")
      .notNull()
      .references(() => forumThreads.id, { onDelete: "cascade" }),
    authorId: integer("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    threadIdx: index("replies_thread_idx").on(table.threadId),
  }),
);

export const forumReports = pgTable("forum_reports", {
  id: serial("id").primaryKey(),
  threadId: integer("thread_id").references(() => forumThreads.id, { onDelete: "cascade" }),
  replyId: integer("reply_id").references(() => forumReplies.id, { onDelete: "cascade" }),
  reporterId: integer("reporter_id")
    .notNull()
    .references(() => profiles.id, { onDelete: "cascade" }),
  reason: text("reason").notNull().default(""),
  status: text("status").notNull().default("open"), // 'open' | 'dismissed'
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* -------------------------------------------------------------- assignments */

export const assignments = pgTable(
  "assignments",
  {
    id: serial("id").primaryKey(),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    dueDate: timestamp("due_date", { withTimezone: true }),
    /** NULL = course-level assignment shared by every offering of the course. */
    offeringId: integer("offering_id").references(() => courseOfferings.id, { onDelete: "set null" }),
    maxPoints: integer("max_points").notNull().default(100),
    createdBy: integer("created_by").references(() => profiles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courseIdx: index("assignments_course_idx").on(table.courseId),
  }),
);

export const assignmentSubmissions = pgTable(
  "assignment_submissions",
  {
    id: serial("id").primaryKey(),
    assignmentId: integer("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull().default("application/octet-stream"),
    sizeBytes: integer("size_bytes").notNull().default(0),
    data: bytea("data").notNull(),
    note: text("note").notNull().default(""),
    grade: integer("grade"),
    feedback: text("feedback"),
    submittedAt: timestamp("submitted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    gradedAt: timestamp("graded_at", { withTimezone: true }),
  },
  (table) => ({
    uniqueSubmission: uniqueIndex("submissions_unique").on(
      table.assignmentId,
      table.profileId,
    ),
  }),
);

/* -------------------------------------------- news and notifications */

export const announcements = pgTable("announcements", {
  id: serial("id").primaryKey(),
  courseId: integer("course_id").references(() => courses.id, { onDelete: "cascade" }),
  /** NULL = course-level announcement shared by every offering of the course. */
  offeringId: integer("offering_id").references(() => courseOfferings.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    profileIdx: index("notif_profile_idx").on(table.profileId, table.read),
  }),
);

/* -------------------------------------------------- study sessions & more */

export const studySessions = pgTable("study_sessions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  courseId: integer("course_id").references(() => courses.id, { onDelete: "set null" }),
  sessionAt: timestamp("session_at", { withTimezone: true }).notNull(),
  meetingUrl: text("meeting_url").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const presentations = pgTable("presentations", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  presenter: text("presenter").notNull().default(""),
  courseId: integer("course_id").references(() => courses.id, { onDelete: "set null" }),
  week: integer("week"),
  sessionDate: timestamp("session_date", { withTimezone: true }),
  notes: text("notes").notNull().default(""),
  materialId: integer("material_id").references(() => materials.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const flashcards = pgTable("flashcards", {
  id: serial("id").primaryKey(),
  courseId: integer("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  week: integer("week"),
  front: text("front").notNull(),
  back: text("back").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------- rate limits */

/**
 * Fixed-window counters for authentication endpoints. Keys look like
 * "login:1.2.3.4:user@example.com". Database-backed because serverless
 * instances cannot share in-memory counters. Expired rows are cleaned up
 * opportunistically by the limiter itself.
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/* -------------------------------------------------- academic structure */
/* University-wide model (migrations 003–007). See docs/MIGRATION-DESIGN.md. */

/**
 * Colleges, schools/faculties, institutes and departments as one
 * self-referencing tree (UG: College → School/Faculty → Department).
 */
export const academicUnits = pgTable(
  "academic_units",
  {
    id: serial("id").primaryKey(),
    parentId: integer("parent_id"),
    kind: text("kind").notNull(), // university|college|school|faculty|institute|department|unit
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    description: text("description").notNull().default(""),
    /** Admin confirms the entry against official university sources. */
    verified: boolean("verified").notNull().default(false),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    parentIdx: index("academic_units_parent_idx").on(table.parentId),
  }),
);

export const programmes = pgTable(
  "programmes",
  {
    id: serial("id").primaryKey(),
    departmentId: integer("department_id")
      .notNull()
      .references(() => academicUnits.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    degreeType: text("degree_type").notNull().default("undergraduate"),
    durationYears: integer("duration_years"),
    description: text("description").notNull().default(""),
    published: boolean("published").notNull().default(false),
    verified: boolean("verified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    departmentIdx: index("programmes_department_idx").on(table.departmentId),
  }),
);

/** Level labels are per-programme (Level 100 / Part I / MPhil Year 1), ordered by rank. */
export const programmeLevels = pgTable(
  "programme_levels",
  {
    id: serial("id").primaryKey(),
    programmeId: integer("programme_id")
      .notNull()
      .references(() => programmes.id, { onDelete: "cascade" }),
    rank: integer("rank").notNull(),
    label: text("label").notNull(),
  },
  (table) => ({
    uniqueRank: uniqueIndex("programme_levels_programme_id_rank_key").on(
      table.programmeId,
      table.rank,
    ),
  }),
);

export const curricula = pgTable(
  "curricula",
  {
    id: serial("id").primaryKey(),
    programmeId: integer("programme_id")
      .notNull()
      .references(() => programmes.id, { onDelete: "cascade" }),
    versionLabel: text("version_label").notNull(),
    effectiveFromYear: text("effective_from_year").notNull(),
    status: text("status").notNull().default("draft"), // draft|active|superseded
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    uniqueVersion: uniqueIndex("curricula_programme_id_version_label_key").on(
      table.programmeId,
      table.versionLabel,
    ),
  }),
);

/**
 * Compulsory/elective lives HERE, per programme curriculum version —
 * never as a global property of the course.
 */
export const curriculumRequirements = pgTable(
  "curriculum_requirements",
  {
    id: serial("id").primaryKey(),
    curriculumId: integer("curriculum_id")
      .notNull()
      .references(() => curricula.id, { onDelete: "cascade" }),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    requirement: text("requirement").notNull().default("compulsory"), // compulsory|elective|optional
    levelRank: integer("level_rank").notNull().default(1),
    semester: integer("semester"),
    creditsOverride: integer("credits_override"),
    electiveGroup: text("elective_group"),
    minGroupCredits: integer("min_group_credits"),
  },
  (table) => ({
    curriculumIdx: index("curriculum_requirements_curriculum_idx").on(table.curriculumId),
    courseIdx: index("curriculum_requirements_course_idx").on(table.courseId),
    uniquePair: uniqueIndex("curriculum_requirements_curriculum_id_course_id_key").on(
      table.curriculumId,
      table.courseId,
    ),
  }),
);

export const academicTerms = pgTable(
  "academic_terms",
  {
    id: serial("id").primaryKey(),
    academicYear: text("academic_year").notNull(),
    name: text("name").notNull(),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
    teachingWeeks: integer("teaching_weeks").notNull().default(13),
    isCurrent: boolean("is_current").notNull().default(false),
  },
  (table) => ({
    uniqueTerm: uniqueIndex("academic_terms_academic_year_name_key").on(
      table.academicYear,
      table.name,
    ),
  }),
);

/** A course taught in a specific term/section/campus. Course ≠ offering. */
export const courseOfferings = pgTable(
  "course_offerings",
  {
    id: serial("id").primaryKey(),
    courseId: integer("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    termId: integer("term_id")
      .notNull()
      .references(() => academicTerms.id, { onDelete: "restrict" }),
    sectionLabel: text("section_label").notNull().default("A"),
    campus: text("campus").notNull().default("Legon"),
    lecturerName: text("lecturer_name").notNull().default(""),
    status: text("status").notNull().default("open"), // draft|open|closed|archived
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    courseIdx: index("course_offerings_course_idx").on(table.courseId),
    termIdx: index("course_offerings_term_idx").on(table.termId),
    uniqueOffering: uniqueIndex(
      "course_offerings_course_id_term_id_section_label_campus_key",
    ).on(table.courseId, table.termId, table.sectionLabel, table.campus),
  }),
);

export const offeringEnrolments = pgTable(
  "offering_enrolments",
  {
    id: serial("id").primaryKey(),
    offeringId: integer("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    profileIdx: index("offering_enrolments_profile_idx").on(table.profileId),
    uniquePair: uniqueIndex("offering_enrolments_offering_id_profile_id_key").on(
      table.offeringId,
      table.profileId,
    ),
  }),
);

/** Weekly timetable rows are offering-specific, never global. */
export const offeringSchedule = pgTable(
  "offering_schedule",
  {
    id: serial("id").primaryKey(),
    offeringId: integer("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    dayOfWeek: integer("day_of_week").notNull(), // 1 (Mon) … 7 (Sun)
    startsAt: time("starts_at").notNull(),
    endsAt: time("ends_at").notNull(),
    location: text("location").notNull().default(""),
    kind: text("kind").notNull().default("lecture"), // lecture|tutorial|lab|seminar
  },
  (table) => ({
    offeringIdx: index("offering_schedule_offering_idx").on(table.offeringId),
  }),
);

/* ------------------------------------------------------------- licensing */

export const licenses = pgTable("licenses", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const materialLicenses = pgTable(
  "material_licenses",
  {
    materialId: integer("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    licenseId: integer("license_id")
      .notNull()
      .references(() => licenses.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.materialId, table.licenseId] }),
  }),
);

export const profileLicenses = pgTable(
  "profile_licenses",
  {
    id: serial("id").primaryKey(),
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    licenseId: integer("license_id")
      .notNull()
      .references(() => licenses.id, { onDelete: "cascade" }),
    grantedBy: integer("granted_by").references(() => profiles.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    profileIdx: index("profile_licenses_profile_idx").on(table.profileId),
    uniquePair: uniqueIndex("profile_licenses_profile_id_license_id_key").on(
      table.profileId,
      table.licenseId,
    ),
  }),
);

/* --------------------------------------------------------------- auditing */

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorId: integer("actor_id").references(() => profiles.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull().default(""),
    details: jsonb("details")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    entityIdx: index("audit_log_entity_idx").on(table.entity, table.entityId),
  }),
);
