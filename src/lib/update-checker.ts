"use client";

import packageJson from "../../package.json";

const GITHUB_OWNER = "ANL-694";
const GITHUB_REPO = "luanzhi-toolbox";
const GITHUB_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`;
const TOOLBOX_UPDATE_URL = "https://sjz.anlmc.top/api/toolbox/updates/latest?product=luanzhi-toolbox";
const TOOLBOX_RELEASES_URL = "https://sjz.anlmc.top/api/toolbox/updates?product=luanzhi-toolbox";
const REQUEST_TIMEOUT_MS = 5000;

export const CURRENT_VERSION = `v${packageJson.version}`;

export interface ReleaseInfo {
  tag_name: string;
  name: string;
  body: string;
  assets: Array<{
    name: string;
    browser_download_url: string;
    size: number;
  }>;
  published_at: string;
  html_url: string;
}

const releaseUrl = (path: string) => `${GITHUB_API}/releases${path}`;
const releaseHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

function requestOptions(headers?: HeadersInit): RequestInit {
  return {
    cache: "no-store",
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
}

function isReleaseInfo(value: unknown): value is ReleaseInfo {
  if (!value || typeof value !== "object") return false;
  const release = value as Partial<ReleaseInfo>;
  if (!/^v?\d+\.\d+\.\d+$/.test(release.tag_name || "")) return false;
  if (!Array.isArray(release.assets) || release.assets.length === 0) return false;
  if (!release.html_url?.startsWith(`https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/`)) return false;
  return release.assets.every((asset) =>
    typeof asset.name === "string" &&
    typeof asset.size === "number" &&
    typeof asset.browser_download_url === "string" &&
    asset.browser_download_url.startsWith(`https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`),
  );
}

async function fetchJson(url: string, options?: RequestInit): Promise<unknown | null> {
  try {
    const response = await fetch(url, options);
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function latestRelease(...values: unknown[]): ReleaseInfo | null {
  const releases = values.filter(isReleaseInfo);
  if (!releases.length) return null;
  return releases.reduce((latest, candidate) =>
    compareVersions(latest.tag_name, candidate.tag_name) ? candidate : latest,
  );
}

function releaseList(value: unknown): ReleaseInfo[] {
  return Array.isArray(value) ? value.filter(isReleaseInfo) : [];
}

function mergeReleaseLists(...values: unknown[]): ReleaseInfo[] {
  const releasesByVersion = new Map<string, ReleaseInfo>();
  for (const release of values.flatMap(releaseList)) {
    const version = release.tag_name.replace(/^v/, "");
    const current = releasesByVersion.get(version);
    if (!current || compareVersions(current.tag_name, release.tag_name)) {
      releasesByVersion.set(version, release);
    }
  }
  return [...releasesByVersion.values()].sort((left, right) => {
    if (compareVersions(left.tag_name, right.tag_name)) return 1;
    if (compareVersions(right.tag_name, left.tag_name)) return -1;
    return 0;
  });
}

export async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  const [siteRelease, githubRelease] = await Promise.all([
    fetchJson(TOOLBOX_UPDATE_URL, requestOptions()),
    fetchJson(releaseUrl("/latest"), requestOptions(releaseHeaders)),
  ]);
  return latestRelease(siteRelease, githubRelease);
}

export async function fetchAllReleases(): Promise<ReleaseInfo[]> {
  const [siteReleases, githubReleases] = await Promise.all([
    fetchJson(TOOLBOX_RELEASES_URL, requestOptions()),
    fetchJson(releaseUrl("?per_page=100"), requestOptions(releaseHeaders)),
  ]);
  return mergeReleaseLists(siteReleases, githubReleases);
}

export async function fetchReleaseByTag(tag: string): Promise<ReleaseInfo | null> {
  const normalizedTag = tag.startsWith("v") ? tag : `v${tag}`;
  const githubTags = [...new Set([tag, normalizedTag])];
  const [siteReleases, ...githubReleases] = await Promise.all([
    fetchJson(TOOLBOX_RELEASES_URL, requestOptions()),
    ...githubTags.map((versionTag) =>
      fetchJson(releaseUrl(`/tags/${encodeURIComponent(versionTag)}`), requestOptions(releaseHeaders)),
    ),
  ]);
  const siteRelease = releaseList(siteReleases).find((release) =>
    release.tag_name === tag || release.tag_name === normalizedTag,
  );
  const matchingGitHubReleases = githubReleases.filter(
    (release): release is ReleaseInfo =>
      isReleaseInfo(release) && (release.tag_name === tag || release.tag_name === normalizedTag),
  );
  return latestRelease(siteRelease, ...matchingGitHubReleases);
}

export function compareVersions(current: string, latest: string): boolean {
  const cleanCurrent = current.replace(/^v/, "");
  const cleanLatest = latest.replace(/^v/, "");

  const currentParts = cleanCurrent.split(".").map(Number);
  const latestParts = cleanLatest.split(".").map(Number);

  for (let i = 0; i < Math.max(currentParts.length, latestParts.length); i++) {
    const currentPart = currentParts[i] || 0;
    const latestPart = latestParts[i] || 0;

    if (latestPart > currentPart) return true;
    if (latestPart < currentPart) return false;
  }

  return false;
}
