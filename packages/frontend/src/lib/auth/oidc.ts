import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import * as oidc from "openid-client";
import { z } from "zod";
import { OIDC_AVATAR_PATH } from "@/lib/avatar";
import { db, users } from "@/lib/db";
import { getPublicOrigin } from "@/lib/seo/urls";

const FLOW_COOKIE = "tt_oidc_flow";
const CALLBACK_PATH = "/api/auth/oidc/callback";
const FlowSchema = z.object({
  state: z.string().min(1),
  nonce: z.string().min(1),
  verifier: z.string().min(1),
  returnTo: z.string(),
});

export function isOidcEnabled(): boolean {
  return Boolean(process.env.OIDC_ISSUER?.trim());
}

export function oidcCallbackUrl(): URL {
  return new URL(CALLBACK_PATH, getPublicOrigin());
}

export async function loadOidcClient() {
  const issuer = new URL(process.env.OIDC_ISSUER?.trim() ?? "");
  const clientId = process.env.OIDC_CLIENT_ID?.trim();
  const secret = process.env.OIDC_CLIENT_SECRET;
  if (issuer.protocol !== "https:" || issuer.username || issuer.password || issuer.search || issuer.hash || !clientId || !secret) {
    throw new Error("Invalid OIDC provider configuration");
  }

  return oidc.discovery(issuer, clientId, secret, oidc.ClientSecretBasic(secret), {
    execute: [oidc.enableNonRepudiationChecks],
  });
}

export async function beginOidcLogin(returnTo: string): Promise<URL> {
  const client = await loadOidcClient();
  const callback = oidcCallbackUrl();
  const flow = {
    state: oidc.randomState(),
    nonce: oidc.randomNonce(),
    verifier: oidc.randomPKCECodeVerifier(),
    returnTo,
  };
  const url = oidc.buildAuthorizationUrl(client, {
    response_type: "code",
    redirect_uri: callback.href,
    scope: "openid profile email",
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
    code_challenge_method: "S256",
  });

  (await cookies()).set(FLOW_COOKIE, JSON.stringify(flow), {
    httpOnly: true,
    secure: callback.protocol === "https:",
    sameSite: "lax",
    path: CALLBACK_PATH,
    maxAge: 600,
  });
  return url;
}

export async function finishOidcLogin(request: Request) {
  const cookieStore = await cookies();
  const raw = cookieStore.get(FLOW_COOKIE)?.value;
  if (!raw) throw new Error("Missing OIDC login flow");
  cookieStore.set(FLOW_COOKIE, "", { path: CALLBACK_PATH, maxAge: 0 });
  const flow = FlowSchema.parse(JSON.parse(raw));

  const callback = oidcCallbackUrl();
  callback.search = new URL(request.url).search;
  const client = await loadOidcClient();
  const tokens = await oidc.authorizationCodeGrant(client, callback, {
    expectedState: flow.state,
    expectedNonce: flow.nonce,
    pkceCodeVerifier: flow.verifier,
  });
  const claims = tokens.claims();
  if (!claims?.sub) throw new Error("Missing OIDC subject");

  const profile = await oidc.fetchUserInfo(client, tokens.access_token, claims.sub);
  const issuer = client.serverMetadata().issuer;
  const userId = await findOrCreateOidcUser(issuer, claims.sub, profile);
  return { userId, returnTo: flow.returnTo };
}

async function findOrCreateOidcUser(issuer: string, subject: string, profile: oidc.UserInfoResponse) {
  const identity = and(eq(users.oidcIssuer, issuer), eq(users.oidcSubject, subject));
  const findUser = () => db.query.users.findFirst({ where: identity, columns: { id: true } });
  const user = await findUser();
  if (user) return user.id;

  // The issuer and subject identify the account. The provider's username is
  // used for the public profile, with a stable suffix only on collision.
  const stem = profile.preferred_username?.toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 20).replace(/-+$/g, "") || "user";
  const suffix = createHash("sha256").update(JSON.stringify([issuer, subject])).digest("hex").slice(0, 12);

  for (const username of [stem, `${stem}-${suffix}`]) {
    const [created] = await db.insert(users).values({
      oidcIssuer: issuer,
      oidcSubject: subject,
      username,
      displayName: profile.name?.trim().slice(0, 255) || null,
      avatarUrl: new URL(OIDC_AVATAR_PATH, getPublicOrigin()).href,
      email: profile.email_verified === true && profile.email && profile.email.length <= 255 ? profile.email : null,
    }).onConflictDoNothing().returning({ id: users.id });
    if (created) return created.id;

    // Another callback for this subject may have completed the insert.
    const existing = await findUser();
    if (existing) return existing.id;
  }
  throw new Error("Could not allocate an OIDC profile handle");
}
