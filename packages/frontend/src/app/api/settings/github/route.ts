import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAuthorizationUrl, isGitHubOAuthConfigured } from "@/lib/auth/github";
import { githubSettingsUrl, updateLinkedGitHub } from "@/lib/auth/githubLink";
import { getSessionFromRequest } from "@/lib/auth/requestSession";

const cookieOptions = { allowAuthorizationHeader: false };

export async function POST(request: Request) {
  const session = await getSessionFromRequest(request, cookieOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (session.githubId !== null || !isGitHubOAuthConfigured()) {
    return NextResponse.redirect(githubSettingsUrl("unavailable"), 303);
  }

  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  (await cookies()).set("oauth_state", JSON.stringify({ state, verifier, linkUserId: session.id }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });
  return NextResponse.redirect(getAuthorizationUrl(state, challenge), 303);
}

export async function DELETE(request: Request) {
  const session = await getSessionFromRequest(request, cookieOptions);
  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (session.githubId !== null) {
    return NextResponse.json({ error: "GitHub is your sign-in provider" }, { status: 409 });
  }

  try {
    if (!await updateLinkedGitHub(session.id, null)) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    return NextResponse.json({ linkedGithubLogin: null });
  } catch (error) {
    console.error("Failed to unlink GitHub", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "Failed to unlink GitHub" }, { status: 500 });
  }
}
