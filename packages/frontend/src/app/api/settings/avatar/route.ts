import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { MAX_AVATAR_BYTES, uploadedAvatarKey } from "@/lib/avatar";
import { deleteUploadedAvatar, isAvatarStorageConfigured, putAvatar } from "@/lib/avatarStorage";
import { getSessionFromRequest } from "@/lib/auth/requestSession";
import { invalidateUserIdentityCaches } from "@/lib/auth/syncGitHubUser";
import { db, users } from "@/lib/db";
import { getPublicOrigin } from "@/lib/seo/urls";

const cookieOptions = { allowAuthorizationHeader: false };
const avatarFields = { avatarUrl: users.avatarUrl, username: users.username };

function avatarVersion(userId: string, previousUrl: string | null) {
  return and(eq(users.id, userId), sql`${users.avatarUrl} IS NOT DISTINCT FROM ${previousUrl}`);
}

async function readUpload(request: Request): Promise<Buffer | null> {
  if (!request.body) return Buffer.alloc(0);
  if (Number(request.headers.get("Content-Length")) > MAX_AVATAR_BYTES) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.length;
      if (size > MAX_AVATAR_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

async function avatarResponse(userId: string, oldUrl: string | null, updated: { username: string; avatarUrl: string | null }) {
  await deleteUploadedAvatar(userId, oldUrl);
  await invalidateUserIdentityCaches({ usernames: [updated.username], userIds: [userId] });
  return NextResponse.json({ avatarUrl: updated.avatarUrl });
}

export async function PUT(request: Request) {
  const session = await getSessionFromRequest(request, cookieOptions);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isAvatarStorageConfigured()) {
    return NextResponse.json({ error: "Photo uploads are unavailable" }, { status: 503 });
  }

  const input = await readUpload(request);
  if (!input) return NextResponse.json({ error: "Choose an image under 2 MB" }, { status: 413 });

  let image: Buffer;
  try {
    const source = sharp(input, { limitInputPixels: 25_000_000 });
    const { format } = await source.metadata();
    if (format !== "jpeg" && format !== "png" && format !== "webp") {
      return NextResponse.json({ error: "Choose a JPEG, PNG, or WebP image" }, { status: 415 });
    }
    image = await source.rotate()
      .resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer();
  } catch {
    return NextResponse.json({ error: "Could not read this image" }, { status: 400 });
  }

  const key = `avatars/${session.id}/${randomUUID()}.webp`;
  const avatarUrl = new URL(`/api/${key}`, getPublicOrigin()).href;
  try {
    await putAvatar(key, image);
    const [updated] = await db.update(users).set({
      avatarUrl,
      providerAvatarUrl: uploadedAvatarKey(session.avatarUrl) ? users.providerAvatarUrl : users.avatarUrl,
    }).where(avatarVersion(session.id, session.avatarUrl)).returning(avatarFields);
    if (!updated) {
      await deleteUploadedAvatar(session.id, avatarUrl);
      return NextResponse.json({ error: "The photo changed. Reload Settings and try again." }, { status: 409 });
    }
    return avatarResponse(session.id, session.avatarUrl, updated);
  } catch (error) {
    console.error("Photo upload failed", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "Failed to upload photo" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const session = await getSessionFromRequest(request, cookieOptions);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!uploadedAvatarKey(session.avatarUrl)) {
    return NextResponse.json({ avatarUrl: session.avatarUrl });
  }

  try {
    const [updated] = await db.update(users).set({
      avatarUrl: users.providerAvatarUrl,
      providerAvatarUrl: null,
    }).where(avatarVersion(session.id, session.avatarUrl)).returning(avatarFields);
    if (!updated) {
      return NextResponse.json({ error: "The photo changed. Reload Settings and try again." }, { status: 409 });
    }
    return avatarResponse(session.id, session.avatarUrl, updated);
  } catch (error) {
    console.error("Photo removal failed", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "Failed to remove photo" }, { status: 500 });
  }
}
