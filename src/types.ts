export interface ReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  downloadCount?: number;
}

export interface AppRelease {
  id: string;
  tag: string;
  title: string;
  publishedAt: string;
  body: string;
  prerelease: boolean;
  htmlUrl?: string;
  assets: ReleaseAsset[];
}

export interface RepoEntry {
  id: string;
  slug: string;
  name: string;
  repo: string; // owner/repo
  summary: string;
  homepage?: string;
  latestVersion: string;
  releaseUrl?: string;
  publishedAt?: string;
  licenseSpdx: string;
  licenseText: string;
  docPath: string; // e.g. README.md
  docMarkdown: string;
  releases: AppRelease[];
  lastSyncedAt?: string;
  syncError?: string;
  isExample?: boolean;
}

export interface HubRepoConfig {
  repoName: string;
  title: string;
  description: string;
  owner: string;
  enableDailyCron: boolean;
  cronHourUtc: number;
  syncDocs: boolean;
  syncLicenses: boolean;
  generateReleasesLog: boolean;
  enableWebhookDispatch: boolean;
}

export interface GeneratedRepoFile {
  path: string;
  content: string;
  kind: 'markdown' | 'json' | 'yaml' | 'javascript' | 'text';
  editableAppId?: string;
  editableField?: 'docMarkdown' | 'licenseText';
}
