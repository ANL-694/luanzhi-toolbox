import { invoke, isTauri } from "@tauri-apps/api/core";

const CACHE_KEY_PREFIX = "luanzhi-loadouts-cache-v1";

export interface LuanzhiLoadout {
  id: string;
  title: string;
  weapon: string;
  mode: string;
  code: string;
  description: string;
  season: string;
  priceLabel: string;
}

export interface LuanzhiLoadoutsResponse {
  items: LuanzhiLoadout[];
  total: number;
  status: string;
  fetchedAt: string | null;
  syncWarning: string | null;
}

function isLoadoutsResponse(value: unknown): value is LuanzhiLoadoutsResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<LuanzhiLoadoutsResponse>;
  return Array.isArray(response.items)
    && response.items.every((item) =>
      typeof item?.id === "string"
      && typeof item?.title === "string"
      && typeof item?.weapon === "string"
      && typeof item?.mode === "string"
      && typeof item?.code === "string"
      && typeof item?.description === "string"
      && typeof item?.season === "string"
      && typeof item?.priceLabel === "string",
    )
    && Number.isSafeInteger(response.total)
    && (response.total ?? -1) >= 0
    && typeof response.status === "string"
    && (response.fetchedAt === null || typeof response.fetchedAt === "string")
    && (response.syncWarning === null || typeof response.syncWarning === "string");
}

function readCachedLoadouts(recommended: boolean): LuanzhiLoadoutsResponse | null {
  try {
    const cached = localStorage.getItem(`${CACHE_KEY_PREFIX}-${recommended ? "recommended" : "all"}`);
    if (!cached) return null;
    const parsed: unknown = JSON.parse(cached);
    if (!isLoadoutsResponse(parsed)) return null;
    return {
      ...parsed,
      status: "stale",
      syncWarning: "改枪码服务暂不可用，当前显示本机上次成功加载的数据。",
    };
  } catch {
    return null;
  }
}

function saveCachedLoadouts(recommended: boolean, response: LuanzhiLoadoutsResponse): void {
  try {
    localStorage.setItem(
      `${CACHE_KEY_PREFIX}-${recommended ? "recommended" : "all"}`,
      JSON.stringify(response),
    );
  } catch {
    // 缓存不可用时仍正常使用在线数据。
  }
}

async function readBundledLoadouts(
  recommended: boolean,
  signal: AbortSignal,
): Promise<LuanzhiLoadoutsResponse | null> {
  const response = await fetch("/luanzhi-loadouts.json", {
    signal,
    credentials: "omit",
  });
  if (!response.ok) return null;

  const snapshot: unknown = await response.json();
  if (!snapshot || typeof snapshot !== "object") return null;

  const catalog = snapshot as {
    all?: unknown;
    recommended?: unknown;
  };
  const result = recommended ? catalog.recommended : catalog.all;
  if (!isLoadoutsResponse(result)) return null;
  return {
    ...result,
    status: "stale",
    syncWarning: result.syncWarning
      || "改枪码服务暂不可用，当前显示随软件附带的本地快照。",
  };
}

export async function fetchLuanzhiLoadouts(
  recommended: boolean,
  signal: AbortSignal,
): Promise<LuanzhiLoadoutsResponse> {
  try {
    if (isTauri()) {
      const response = await invoke<LuanzhiLoadoutsResponse>("get_luanzhi_loadouts", { recommended });
      if (!isLoadoutsResponse(response)) {
        throw new Error("改枪码服务返回的数据格式不正确。");
      }
      saveCachedLoadouts(recommended, response);
      return response;
    }

    const path = recommended ? "recommended" : "all";
    const response = await fetch(`/api/luanzhi-loadouts/${path}`, {
      signal,
      credentials: "omit",
    });
    if (!response.ok) {
      throw new Error(`改枪码服务暂不可用（HTTP ${response.status}），请稍后重试。`);
    }
    const result: unknown = await response.json();
    if (!isLoadoutsResponse(result)) {
      throw new Error("改枪码服务返回的数据格式不正确。");
    }
    saveCachedLoadouts(recommended, result);
    return result;
  } catch (error) {
    if (signal.aborted) throw error;
    try {
      const bundled = await readBundledLoadouts(recommended, signal);
      if (signal.aborted) throw error;
      if (bundled) {
        saveCachedLoadouts(recommended, bundled);
        return bundled;
      }
    } catch {
      if (signal.aborted) throw error;
    }
    const cached = readCachedLoadouts(recommended);
    if (cached) return cached;
    throw error;
  }
}
