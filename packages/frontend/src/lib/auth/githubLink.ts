import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db, users } from "@/lib/db";
import { getPublicOrigin } from "@/lib/seo/urls";
import { isValidGitHubUsername } from "@/lib/validation/username";
import { exchangeCodeForToken, getGitHubUser } from "./github";
import { getSession } from "./session";
import { invalidateUserIdentityCaches } from "./syncGitHubUser";

export const githubLinkStateSchema = z.object({
  state: z.string().min(1),
  linkUserId: z.string().uuid(),
  verifier: z.string().min(43).max(128),
});

type GitHubLinkStatus = "linked" | "conflict" | "failed" | "unavailable";

export function githubSettingsUrl(status: GitHubLinkStatus): URL {
  const url = new URL("/settings", getPublicOrigin());
  url.searchParams.set("github", status);
  return url;
}

export async function updateLinkedGitHub(userId: string, account: { id: number; login: string } | null) {
  const [updated] = await db.update(users).set({
    linkedGithubId: account?.id ?? null,
    linkedGithubLogin: account?.login ?? null,
  }).where(and(eq(users.id, userId), isNotNull(users.oidcSubject)))
    .returning({ id: users.id, username: users.username });
  if (!updated) return false;
  await invalidateUserIdentityCaches({ usernames: [updated.username], userIds: [updated.id] });
  return true;
}

export async function finishGitHubLink(
  flow: z.infer<typeof githubLinkStateSchema>,
  code: string,
): Promise<GitHubLinkStatus> {
  const session = await getSession();
  if (session?.id !== flow.linkUserId || session.githubId !== null) {
    return "failed";
  }

  try {
    const token = await exchangeCodeForToken(code, flow.verifier);
    const account = await getGitHubUser(token);
    if (!Number.isSafeInteger(account.id) || account.id <= 0 ||
        typeof account.login !== "string" || !isValidGitHubUsername(account.login)) {
      return "failed";
    }

    return await updateLinkedGitHub(session.id, account) ? "linked" : "failed";
  } catch (error) {
    // postgres-js can be wrapped by Drizzle. The update only changes the
    // linked identity, so a unique violation means another profile linked it.
    const failure = error as { code?: string; cause?: { code?: string } } | null;
    if (failure?.code === "23505" || failure?.cause?.code === "23505") {
      return "conflict";
    }
    console.error("GitHub account linking failed", error instanceof Error ? error.name : "Unknown error");
    return "failed";
  }
}
