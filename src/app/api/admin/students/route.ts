import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { requireApiAdmin } from "@/lib/admin-guard";
import { createPasswordResetToken } from "@/lib/auth";
import { accountActionError } from "@/lib/account-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Issue a one-time password reset link for a student. Shown once, valid 1 hour. */
export async function POST(request: Request) {
  const { profile, response } = await requireApiAdmin();
  if (response) return response;

  let payload: { profileId?: number } = {};
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const targetId = Number(payload.profileId);
  if (!Number.isFinite(targetId)) return NextResponse.json({ error: "Missing student." }, { status: 400 });

  const rows = await db.select().from(profiles).where(eq(profiles.id, targetId)).limit(1);
  const target = rows[0];
  if (!target) return NextResponse.json({ error: "Student not found." }, { status: 404 });

  // Staff (and especially the owner) can only be reset by the owner.
  const refusal = accountActionError("reset", profile!, target);
  if (refusal) {
    return NextResponse.json({ error: refusal }, { status: 403 });
  }
  const token = await createPasswordResetToken(target.id);
  return NextResponse.json({ ok: true, path: `/reset?token=${token}` });
}

export async function DELETE(request: Request) {
  const { profile, response } = await requireApiAdmin();
  if (response) return response;
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isFinite(id)) return NextResponse.json({ error: "Missing id." }, { status: 400 });
  const target = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  if (!target[0]) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Owner protection: the owner account can never be deleted, and only the
  // owner may remove another administrator.
  const refusal = accountActionError("delete", profile!, { id: target[0].id, role: target[0].role });
  if (refusal) {
    return NextResponse.json({ error: refusal }, { status: 403 });
  }
  await db.delete(profiles).where(eq(profiles.id, id));
  return NextResponse.json({ ok: true });
}
