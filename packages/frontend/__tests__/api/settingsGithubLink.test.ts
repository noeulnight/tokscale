import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => {
  const returning = vi.fn();
  const set = vi.fn(() => ({ where: () => ({ returning }) }));
  return {
    getSession: vi.fn(),
    createSession: vi.fn(),
    exchangeCodeForToken: vi.fn(),
    getGitHubUser: vi.fn(),
    invalidateUserIdentityCaches: vi.fn(),
    set,
    returning,
    cookies: new Map<string, string>(),
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: mock.cookies.get(name) }),
    set: (name: string, value: string) => mock.cookies.set(name, value),
    delete: (name: string) => mock.cookies.delete(name),
  }),
}));

vi.mock("@/lib/auth/session", () => ({
  getSession: mock.getSession,
  getSessionFromHeader: vi.fn(),
  createSession: mock.createSession,
  setSessionCookie: vi.fn(),
}));

vi.mock("@/lib/auth/github", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/auth/github")>(),
  exchangeCodeForToken: mock.exchangeCodeForToken,
  getGitHubUser: mock.getGitHubUser,
}));

vi.mock("@/lib/auth/syncGitHubUser", () => ({
  invalidateUserIdentityCaches: mock.invalidateUserIdentityCaches,
  rewriteReturnToForRenamedUser: vi.fn(),
  upsertGitHubUserProfile: vi.fn(),
}));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  db: { update: () => ({ set: mock.set }) },
}));

import { GET as callback } from "@/app/api/auth/github/callback/route";
import { GET as beginGitHubSignIn } from "@/app/api/auth/github/route";
import { DELETE, POST } from "@/app/api/settings/github/route";

const origin = "https://tokscale.example";
const user = { id: "d1529fa0-a6ed-481e-97b6-846da29cc7cc", username: "authentik-user", githubId: null };

function settingsRequest(method: string, requestOrigin = origin) {
  return new Request(origin + "/api/settings/github", {
    method, headers: { Origin: requestOrigin },
  });
}

async function startLink() {
  const response = await POST(settingsRequest("POST"));
  expect(response.status).toBe(303);
  return new URL(response.headers.get("Location")!);
}

function finishRequest(state: string) {
  return new Request(origin + "/api/auth/github/callback?" + new URLSearchParams({
    code: "authorization-code", state,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("APP_URL", origin);
  vi.stubEnv("OIDC_ISSUER", "https://oidc.example");
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  mock.cookies.clear();
  mock.getSession.mockResolvedValue(user);
  mock.getGitHubUser.mockResolvedValue({ id: 123, login: "github-user" });
  mock.exchangeCodeForToken.mockResolvedValue("provider-token");
  mock.returning.mockResolvedValue([user]);
});

afterEach(() => vi.unstubAllEnvs());

describe("GitHub profile linking", () => {
  it("links a verified GitHub profile without creating a new sign-in session", async () => {
    const url = await startLink();
    const params = url.searchParams;
    expect(url.origin).toBe("https://github.com");
    expect(params.get("scope")).toBe("read:user");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")).toMatch(/^[\w-]{43}$/);

    const response = await callback(finishRequest(params.get("state")!));
    expect(response.headers.get("Location")).toBe(origin + "/settings?github=linked");
    expect(mock.exchangeCodeForToken).toHaveBeenCalledWith("authorization-code", expect.stringMatching(/^[\w-]{43}$/));
    expect(mock.set).toHaveBeenCalledWith({ linkedGithubId: 123, linkedGithubLogin: "github-user" });
    expect(mock.createSession).not.toHaveBeenCalled();
    expect(mock.cookies.has("oauth_state")).toBe(false);
  });

  it("rejects the callback if the signed-in account changed after starting the link", async () => {
    const url = await startLink();
    mock.getSession.mockResolvedValue({ ...user, id: crypto.randomUUID() });

    const response = await callback(finishRequest(url.searchParams.get("state")!));
    expect(response.headers.get("Location")).toBe(origin + "/settings?github=failed");
    expect(mock.exchangeCodeForToken).not.toHaveBeenCalled();
    expect(mock.set).not.toHaveBeenCalled();
  });

  it("clears the linked identity only for an authenticated settings request", async () => {
    expect((await DELETE(settingsRequest("DELETE", "https://other.example"))).status).toBe(401);
    expect(mock.set).not.toHaveBeenCalled();

    expect((await DELETE(settingsRequest("DELETE"))).status).toBe(200);
    expect(mock.set).toHaveBeenCalledWith({ linkedGithubId: null, linkedGithubLogin: null });
  });

  it("keeps GitHub sign-in behind the configured OpenID Connect provider", async () => {
    const signIn = await beginGitHubSignIn(new Request(origin + "/api/auth/github?returnTo=/settings"));
    expect(signIn.headers.get("Location")).toBe(origin + "/api/auth/login?returnTo=%2Fsettings");

    mock.cookies.set("oauth_state", JSON.stringify({ state: "legacy-login-state", returnTo: "/settings" }));
    const returned = await callback(finishRequest("legacy-login-state"));
    expect(returned.headers.get("Location")).toBe(origin + "/api/auth/login");
    expect(mock.exchangeCodeForToken).not.toHaveBeenCalled();
    expect(mock.createSession).not.toHaveBeenCalled();
  });
});
