import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface CommunityTool {
  id: string;
  name: string;
  version: string | null;
  description: string | null;
  category: string;
  tags: string[];
  author: string | null;
  publisher: string | null;
  homepage: string | null;
  submitted_at: string | null;
  launch_target: string | null;
  file: string | null;
  icon: string | null;
  download_url: string | null;
  download_filter: string | null;
  repo_path: string;
  install_status: "not_installed" | "installed" | "update_available";
  icon_url: string | null;
}

export function useCommunityTools() {
  const [tools, setTools] = useState<CommunityTool[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installPercent, setInstallPercent] = useState<number | null>(null);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [downloadDir, setDownloadDirState] = useState<string>("");
  useEffect(() => {
    invoke<string>("get_community_download_dir")
      .then((dir) => setDownloadDirState(dir))
      .catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await invoke("invalidate_community_cache");
      const data = await invoke<CommunityTool[]>("get_community_tools");
      setTools(data);
      setCategories([...new Set(data.map((t) => t.category))].sort());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const openZip = useCallback(
    async (tool: CommunityTool) => {
      await invoke("open_community_zip", {
        category: tool.category,
        id: tool.id,
        file: tool.file,
      });
    },
    []
  );

  const setDownloadDir = useCallback(async (dir: string) => {
    await invoke<string>("set_community_download_dir", { dir });
    setDownloadDirState(dir);
  }, []);

  const pickDownloadDir = useCallback(async () => {
    const dir = await invoke<string | null>("pick_community_download_dir");
    if (dir) await setDownloadDir(dir);
  }, [setDownloadDir]);

  const install = useCallback(async (tool: CommunityTool) => {
    setInstalling(true);
    setInstallPercent(null);
    setInstallMessage("准备下载...");
    setTools((prev) => prev.map((x) => (x.id === tool.id && x.category === tool.category ? { ...x, install_status: "installed" } : x)));
    try {
      const unlisten = await import("@tauri-apps/api/event").then(({ listen }) =>
        listen<{ message: string; percent?: number | null }>("community-install-progress", (e) => {
          setInstallMessage(e.payload.message);
          const p = e.payload.percent ?? null;
          if (typeof p === "number") setInstallPercent(p);
        })
      );
      await invoke("install_community_tool", {
        category: tool.category,
        id: tool.id,
        file: tool.file,
        downloadUrl: tool.download_url,
      });
      unlisten();
    } finally {
      setInstalling(false);
      setInstallPercent(null);
      setInstallMessage(null);
    }
  }, []);

  return {
    tools,
    categories,
    loading,
    error,
    installing,
    installPercent,
    installMessage,
    refresh,
    install,
    openZip,
    downloadDir,
    setDownloadDir,
    pickDownloadDir,
  };
}
