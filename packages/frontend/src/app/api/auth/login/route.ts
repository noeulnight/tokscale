import { NextResponse } from "next/server";
import { beginOidcLogin, isOidcEnabled } from "@/lib/auth/oidc";
import { sanitizeAuthReturnTo } from "@/lib/auth/returnTo";
import { getPublicOrigin } from "@/lib/seo/urls";

export async function GET(request: Request) {
  const returnTo = sanitizeAuthReturnTo(new URL(request.url).searchParams.get("returnTo"));
  if (!isOidcEnabled()) {
    const githubLogin = new URL("/api/auth/github", getPublicOrigin());
    githubLogin.searchParams.set("returnTo", returnTo);
    return NextResponse.redirect(githubLogin);
  }

  try {
    return NextResponse.redirect(await beginOidcLogin(returnTo));
  } catch (error) {
    console.error("Could not start OIDC login", error instanceof Error ? error.name : "Unknown error");
    return NextResponse.json({ error: "OIDC login is unavailable" }, { status: 503 });
  }
}
