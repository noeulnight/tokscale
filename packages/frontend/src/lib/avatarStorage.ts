import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { uploadedAvatarKey } from "@/lib/avatar";

function storageConfig() {
  const endpoint = process.env.AVATAR_S3_ENDPOINT?.trim();
  const bucket = process.env.AVATAR_S3_BUCKET?.trim();
  const accessKeyId = process.env.AVATAR_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AVATAR_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint, bucket, accessKeyId, secretAccessKey };
}

export function isAvatarStorageConfigured(): boolean {
  return storageConfig() !== null;
}

let storage: { client: S3Client; bucket: string } | undefined;

function getStorage() {
  if (storage) return storage;
  const config = storageConfig();
  if (!config) throw new Error("Avatar storage is not configured");
  storage = {
    bucket: config.bucket,
    client: new S3Client({
      endpoint: config.endpoint,
      region: process.env.AVATAR_S3_REGION?.trim() || "us-east-1",
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      requestHandler: { connectionTimeout: 3000, requestTimeout: 10000 },
    }),
  };
  return storage;
}

export async function putAvatar(key: string, image: Buffer) {
  const { client, bucket } = getStorage();
  await client.send(new PutObjectCommand({
    Bucket: bucket, Key: key, Body: image, ContentType: "image/webp",
  }));
}

export async function getAvatar(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const { client, bucket } = getStorage();
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return object.Body ? new Uint8Array(await object.Body.transformToByteArray()) : null;
  } catch (error) {
    if (error instanceof Error && (error.name === "NoSuchKey" || error.name === "NotFound")) {
      return null;
    }
    throw error;
  }
}

export async function deleteUploadedAvatar(userId: string, avatarUrl: string | null) {
  const key = uploadedAvatarKey(avatarUrl);
  if (!key?.startsWith(`avatars/${userId}/`)) return;
  try {
    const { client, bucket } = getStorage();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    console.error("Failed to remove stored avatar", error instanceof Error ? error.name : "Unknown error");
  }
}
