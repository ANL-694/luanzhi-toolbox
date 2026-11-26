"use client";

const GITHUB_OWNER = "ANL-694";
const GITHUB_REPO = "luanzhi-toolbox";
const GITHUB_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`;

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

export async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  try {
    const response = await fetch(releaseUrl("/latest"), { headers: releaseHeaders });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return data as ReleaseInfo;
  } catch (error) {
    return null;
  }
}

export async function fetchAllReleases(): Promise<ReleaseInfo[]> {
  try {
    const response = await fetch(releaseUrl("?per_page=100"), { headers: releaseHeaders });

    if (!response.ok) {
      return [];
    }

    const data = await response.json();
    return data as ReleaseInfo[];
  } catch (error) {
    return [];
  }
}

export async function fetchReleaseByTag(tag: string): Promise<ReleaseInfo | null> {
  try {
    const response = await fetch(
      releaseUrl(`/tags/${encodeURIComponent(tag)}`),
      { headers: releaseHeaders }
    );

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return data as ReleaseInfo;
  } catch (error) {
    return null;
  }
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
