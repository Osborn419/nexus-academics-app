import Link from "next/link";
import { Lock, LogIn, UserPlus } from "lucide-react";
import type { LockReason } from "@/lib/access-core";

/**
 * Lock UI for the hybrid access model. Locked resources stay VISIBLE in
 * listings (so students can see what signing in or enrolling unlocks) while
 * their content, previews and downloads stay server-side protected.
 */

export type { LockReason };

const REASON_TEXT: Record<LockReason, { badge: string; title: string; body: string }> = {
  "requires-sign-in": {
    badge: "Members",
    title: "Sign in to access this resource",
    body: "This resource is available to every signed-in member of Nexus Academics. Create a free account or sign in to open it.",
  },
  "requires-enrolment": {
    badge: "Enrolled students",
    title: "Enrol in this course to access this resource",
    body: "This resource is reserved for students enrolled in the course. Enrol from the course page, then come back here.",
  },
  "requires-license": {
    badge: "Restricted",
    title: "This resource needs specific access",
    body: "Access to this resource is granted individually by an administrator. If you believe you should have access, contact the admin team.",
  },
};

export function LockBadge({ reason }: { reason: LockReason }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-amber-400/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200/90 ring-1 ring-amber-400/25">
      <Lock className="h-3 w-3" aria-hidden />
      {REASON_TEXT[reason].badge}
    </span>
  );
}

export function LockedPanel({
  reason,
  courseHref,
  signedIn,
}: {
  reason: LockReason;
  courseHref?: string;
  signedIn: boolean;
}) {
  const text = REASON_TEXT[reason];
  return (
    <div className="rounded-3xl border border-amber-400/20 bg-amber-400/[0.04] px-6 py-10 text-center sm:px-10">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/10 ring-1 ring-amber-400/25">
        <Lock className="h-5 w-5 text-amber-300" aria-hidden />
      </span>
      <h2 className="mt-4 text-xl font-semibold text-white">{text.title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">{text.body}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {reason === "requires-sign-in" && !signedIn ? (
          <>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 px-5 py-2.5 text-sm font-semibold text-canvas transition hover:brightness-110"
            >
              <LogIn className="h-4 w-4" /> Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:bg-white/10"
            >
              <UserPlus className="h-4 w-4" /> Create an account
            </Link>
          </>
        ) : null}
        {reason === "requires-enrolment" && courseHref ? (
          <Link
            href={courseHref}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-sky-400 px-5 py-2.5 text-sm font-semibold text-canvas transition hover:brightness-110"
          >
            Go to the course page
          </Link>
        ) : null}
        {reason === "requires-enrolment" && !signedIn ? (
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:bg-white/10"
          >
            <LogIn className="h-4 w-4" /> Sign in first
          </Link>
        ) : null}
      </div>
    </div>
  );
}
