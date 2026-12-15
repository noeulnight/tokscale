import { eq } from "drizzle-orm";
import { uploadedAvatarKey } from "@/lib/avatar";
import { getAvatar, isAvatarStorageConfigured } from "@/lib/avatarStorage";
import { db, users } from "@/lib/db";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ userId: string; file: string }> },
) {
  const { userId, file } = await params;
  const key = uploadedAvatarKey(`/api/avatars/${userId}/${file}`);
  if (!key || !isAvatarStorageConfigured()) return new Response(null, { status: 404 });

  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { avatarUrl: true },
  });
  if (uploadedAvatarKey(user?.avatarUrl) !== key) return new Response(null, { status: 404 });
  const image = await getAvatar(key);
  if (!image) return new Response(null, { status: 404 });

  return new Response(image, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
