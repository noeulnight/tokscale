import { NextResponse } from "next/server";
import { finishOidcLogin, isOidcEnabled } from "@/lib/auth/oidc";
import { sanitizeAuthReturnTo } from "@/lib/auth/returnTo";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { getPublicOrigin } from "@/lib/seo/urls";

export async function GET(request: Request) {
  if (!isOidcEnabled()) {
    return NextResponse.json({ error: "OIDC login is disabled" }, { status: 404 });
  }

  const origin = getPublicOrigin();
  try {
    const { userId, returnTo } = await finishOidcLogin(request);
    const token = await createSession(userId, {
      source: "web",
      userAgent: request.headers.get("user-agent") || undefined,
    });
    await setSessionCookie(token);
    return NextResponse.redirect(new URL(sanitizeAuthReturnTo(returnTo), origin));
  } catch (error) {
    console.warn("OIDC login was not completed", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.redirect(new URL("/leaderboard?error=auth_failed", origin));
  }
}
