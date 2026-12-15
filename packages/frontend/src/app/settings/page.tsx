import type { Metadata } from 'next';
import { isGitHubOAuthConfigured } from '@/lib/auth/github';
import { isAvatarStorageConfigured } from '@/lib/avatarStorage';
import SettingsClient from './SettingsClient';

export const metadata: Metadata = {
  title: 'Settings - Token Usage',
  description: 'Manage your account settings and API tokens',
};

export default async function SettingsPage({ searchParams }: {
  searchParams: Promise<{ github?: string | string[] }>;
}) {
  const { github } = await searchParams;
  return <SettingsClient
    avatarUploadEnabled={isAvatarStorageConfigured()}
    githubLinkEnabled={isGitHubOAuthConfigured()}
    githubLinkResult={typeof github === "string" ? github : undefined}
  />;
}
