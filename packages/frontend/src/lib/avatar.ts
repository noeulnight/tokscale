import { OIDC_USERNAME_PREFIX } from "@/lib/validation/username";

const GITHUB_AVATAR_HOST = "avatars.githubusercontent.com";
export const OIDC_AVATAR_PATH = "/apple-icon.png";
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UPLOADED_AVATAR_PATH = new RegExp(`^/api/(avatars/${UUID}/${UUID}\\.webp)$`);

export function uploadedAvatarKey(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return UPLOADED_AVATAR_PATH.exec(new URL(url, "http://localhost").pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * GitHub serves an avatar at up to 460 px unless asked for less. Request the
 * size that is drawn, doubled for dense screens, so a list of small avatars
 * costs a few KB each instead of tens of KB. Other hosts are left alone.
 */
export function sizedAvatarUrl(avatarUrl: string, displayPx: number): string {
  try {
    const url = new URL(avatarUrl);
    if (url.hostname !== GITHUB_AVATAR_HOST) return avatarUrl;
    url.searchParams.set("s", String(Math.round(displayPx * 2)));
    return url.toString();
  } catch {
    return avatarUrl;
  }
}

function isStoredOidcAvatar(avatarUrl: string): boolean {
  if (!avatarUrl.endsWith(OIDC_AVATAR_PATH)) return false;

  try {
    const url = new URL(avatarUrl);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.href === `${url.origin}${OIDC_AVATAR_PATH}`
    );
  } catch {
    return false;
  }
}

/** An account's avatar at `displayPx`, with a provider-appropriate fallback. */
export function avatarSrc(avatarUrl: string | null | undefined, username: string, displayPx: number): string {
  const key = uploadedAvatarKey(avatarUrl);
  if (key) return `/api/${key}`;
  // The OIDC default is stored as an absolute URL for share images. Serve the
  // built-in asset locally in the browser so Next can optimize it on any host.
  if (avatarUrl && isStoredOidcAvatar(avatarUrl)) return OIDC_AVATAR_PATH;
  if (avatarUrl) return sizedAvatarUrl(avatarUrl, displayPx);
  if (username.startsWith(OIDC_USERNAME_PREFIX)) return OIDC_AVATAR_PATH;
  return `https://github.com/${encodeURIComponent(username)}.png?size=${Math.round(displayPx * 2)}`;
}
