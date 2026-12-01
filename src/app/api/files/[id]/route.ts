import { getFileWithData } from "@/lib/queries";
import { db } from "@/db";
import { materials } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getCurrentProfile, isStaffRole } from "@/lib/auth";
import { mimeFromFilename } from "@/lib/materials";
import { isAllowedBlobUrl } from "@/lib/uploads";
import { deniedStatus, resolveMaterialAccess } from "@/lib/resolve-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Types that must never render inline on our origin (script injection risk). */
const FORCE_DOWNLOAD = /^(text\/html|application\/xhtml|image\/svg|text\/xml|application\/xml|text\/javascript|application\/javascript)/i;

function contentHeaders(opts: {
  mimeType: string;
  filename: string;
  wantsDownload: boolean;
  byteLength?: number;
}): HeadersInit {
  const disposition =
    opts.wantsDownload || FORCE_DOWNLOAD.test(opts.mimeType) ? "attachment" : "inline";
  const asciiName = opts.filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "");
  return {
    "Content-Type": opts.mimeType,
    ...(opts.byteLength !== undefined ? { "Content-Length": String(opts.byteLength) } : {}),
    "Content-Disposition": `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(opts.filename)}`,
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const fileId = Number(id);
  if (!Number.isFinite(fileId)) {
    return new Response("Bad request", { status: 400 });
  }

  // Access check BEFORE any bytes move: the owning material's access level
  // (public / member / enrolled / licensed) + published flag decide, via the
  // central resolveAccess() gate. Staff bypass every gate; orphaned files
  // (no material row) are staff-only.
  const profile = await getCurrentProfile();
  const owner = await db
    .select({
      id: materials.id,
      courseId: materials.courseId,
      offeringId: materials.offeringId,
      access: materials.access,
      published: materials.published,
    })
    .from(materials)
    .where(eq(materials.fileId, fileId))
    .limit(1);
  if (!owner[0]) {
    if (!isStaffRole(profile?.role)) return new Response("File not found", { status: 404 });
  } else {
    const decision = await resolveMaterialAccess(owner[0], profile);
    if (!decision.accessible) {
      const status = deniedStatus(decision);
      const message =
        status === 404 ? "File not found"
        : status === 401 ? "Sign in to access this file"
        : "You do not have access to this file";
      return new Response(message, { status });
    }
  }

  const file = await getFileWithData(fileId);
  if (!file) return new Response("File not found", { status: 404 });

  const wantsDownload = new URL(request.url).searchParams.get("download") === "1";

  if (file.storage === "blob") {
    // SECURITY: stream the blob through this route instead of redirecting.
    // A redirect would hand every visitor the permanent public blob URL,
    // which keeps working even after the material is unpublished. Streaming
    // keeps the storage URL server-side so the access check above stays in
    // force for every request.
    if (!file.publicUrl || !isAllowedBlobUrl(file.publicUrl)) {
      return new Response("File storage reference is missing", { status: 410 });
    }
    let upstream: Response;
    try {
      upstream = await fetch(file.publicUrl, { cache: "no-store" });
    } catch {
      return new Response("File storage is unreachable", { status: 502 });
    }
    if (!upstream.ok || !upstream.body) {
      return new Response("File storage is unavailable", { status: 502 });
    }
    const storedMime = file.mimeType && file.mimeType !== "application/octet-stream"
      ? file.mimeType
      : mimeFromFilename(file.filename);
    const length = Number(upstream.headers.get("content-length"));
    return new Response(upstream.body, {
      headers: contentHeaders({
        mimeType: storedMime,
        filename: file.filename,
        wantsDownload,
        byteLength: Number.isFinite(length) && length > 0 ? length : undefined,
      }),
    });
  }

  if (!file.data) return new Response("File not found", { status: 404 });

  const mimeType = file.mimeType || "application/octet-stream";
  const body = new Uint8Array(file.data);

  return new Response(body, {
    headers: contentHeaders({
      mimeType,
      filename: file.filename,
      wantsDownload,
      byteLength: body.byteLength,
    }),
  });
}
