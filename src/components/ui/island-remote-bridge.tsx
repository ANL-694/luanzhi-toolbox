import { useEffect } from "react";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  applyIslandCommand,
  isIslandRemoteMode,
  IS_ISLAND_WINDOW,
  pushIslandSnapshot,
  setIslandExternalRequested,
  setIslandSnapshotSink,
  setIslandWindowAlive,
} from "./dynamic-island";
import { store } from "@/lib/store";

interface IslandCmdPayload {
  op: "hold" | "extend" | "close" | "click";
  id: string;
  shouldClose?: boolean;
}

export function IslandRemoteBridge() {
  useEffect(() => {
    if (IS_ISLAND_WINDOW || getCurrentWindow().label !== "main") return;

    const unlisteners: UnlistenFn[] = [];
    let disposed = false;
    let lastAliveAt = 0;
    let wasOn = isIslandRemoteMode();

    setIslandSnapshotSink((snapshot) => {
      void emit("island:snapshot", snapshot).catch((error) =>
        console.warn("[Island] snapshot delivery failed:", error)
      );
    });

    const syncAlive = () => {
      setIslandWindowAlive(Date.now() - lastAliveAt < 3000);
      const isOn = isIslandRemoteMode();
      if (isOn && !wasOn) pushIslandSnapshot();
      wasOn = isOn;
    };

    void store
      .get<unknown>("luanzhi_island_external_window")
      .then((value) => {
        if (value === true || value === "true" || value === 1) {
          setIslandExternalRequested(true);
          syncAlive();
        }
      })
      .catch(() => {});

    void (async () => {
      const onReady = await listen("island:ready", () => {
        lastAliveAt = Date.now();
        syncAlive();
        pushIslandSnapshot();
      });
      const onAlive = await listen("island:alive", () => {
        lastAliveAt = Date.now();
        syncAlive();
      });
      const onClosed = await listen("island:closed", () => {
        lastAliveAt = 0;
        syncAlive();
      });
      const onSetting = await listen<{ enabled?: boolean }>("island:setting-changed", (event) => {
        if (event.payload?.enabled === false) lastAliveAt = 0;
        syncAlive();
      });
      const onCommand = await listen<IslandCmdPayload>("island:cmd", (event) => {
        applyIslandCommand(event.payload);
      });

      if (disposed) {
        onReady();
        onAlive();
        onClosed();
        onSetting();
        onCommand();
        return;
      }
      unlisteners.push(onReady, onAlive, onClosed, onSetting, onCommand);
    })();

    const watchdog = setInterval(syncAlive, 1000);

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
      clearInterval(watchdog);
      setIslandSnapshotSink(null);
    };
  }, []);

  return null;
}
