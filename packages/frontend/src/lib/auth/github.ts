import { getPublicOrigin } from "@/lib/seo/urls";

const GITHUB_CALLBACK_PATH = "/api/auth/github/callback";

export function isGitHubOAuthConfigured(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim());
}

export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  email: string | null;
}

/**
 * Get GitHub OAuth authorization URL.
 */
export function getAuthorizationUrl(state: string, linkChallenge?: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID!,
    redirect_uri: new URL(GITHUB_CALLBACK_PATH, getPublicOrigin()).href,
    scope: linkChallenge ? "read:user" : "read:user user:email",
    state,
  });

  if (linkChallenge) {
    params.set("code_challenge", linkChallenge);
    params.set("code_challenge_method", "S256");
    params.set("prompt", "select_account");
  }

  return `https://github.com/login/oauth/authorize?${params}`;
}

/**
 * Exchange authorization code for access token.
 */
export async function exchangeCodeForToken(code: string, verifier?: string): Promise<string> {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: new URL(GITHUB_CALLBACK_PATH, getPublicOrigin()).href,
      ...(verifier ? { code_verifier: verifier } : {}),
    }),
  });

  const data = await response.json();

  if (!response.ok || data.error || typeof data.access_token !== "string" || !data.access_token) {
    throw new Error(
      `GitHub OAuth exchange failed (${response.status})`
    );
  }

  return data.access_token;
}

/**
 * Fetch user profile from GitHub API.
 */
export async function getGitHubUser(accessToken: string): Promise<GitHubUser> {
  const response = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github.v3+json",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch GitHub user: ${response.status}`);
  }

  return response.json();
}

/**
 * Fetch user's primary email from GitHub API.
 */
export async function getGitHubUserEmail(
  accessToken: string
): Promise<string | null> {
  try {
    const response = await fetch("https://api.github.com/user/emails", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github.v3+json",
      },
    });

    if (!response.ok) {
      return null;
    }

    const emails: Array<{ email: string; primary: boolean; verified: boolean }> =
      await response.json();

    const primaryEmail = emails.find((e) => e.primary && e.verified);
    return primaryEmail?.email || null;
  } catch {
    return null;
  }
}
