import {
  Alert,
  AlertDescription,
  AlertIcon,
  Badge,
  Box,
  Button,
  Code,
  Flex,
  HStack,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-shell";
import {
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/special/page-header";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { useAdaptiveTextColor } from "@/hooks/use-adaptive-text-color";
import { useBackground } from "@/contexts/background-context";
import { useThemeColor } from "@/contexts/theme-color-context";

const PLAYER_PATH_KEY = "luanzhi-hongguo-player-path";
const MANAGED_DIRECTORY_KEY = "luanzhi-hongguo-player-directory";
const RELEASE_URL = "https://github.com/yangbin1322/hongguo-player/releases/latest";

interface PlayerStatus {
  installedVersion: string | null;
  executablePath: string | null;
  installDirectory: string;
}

interface PlayerRelease {
  version: string;
  assetSize: number | null;
  releaseUrl: string;
  sha256Available: boolean;
}

interface PlayerInstallResult {
  version: string;
  executablePath: string;
  checksumVerified: boolean;
}

function compareVersions(left: string, right: string) {
  const parse = (value: string) =>
    value.replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10));
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function formatBytes(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getSavedManagedDirectory() {
  try {
    return localStorage.getItem(MANAGED_DIRECTORY_KEY);
  } catch {
    return null;
  }
}

export default function HongguoPlayerPage() {
  const toast = useDynamicIsland("rocket");
  const { getActiveColor, getContrastTextColor } = useThemeColor();
  const { liquidGlassEnabled, liquidGlassBlur } = useBackground();
  const adaptive = useAdaptiveTextColor();
  const [status, setStatus] = useState<PlayerStatus | null>(null);
  const [latest, setLatest] = useState<PlayerRelease | null>(null);
  const [manualPath, setManualPath] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const [isSelectingDirectory, setIsSelectingDirectory] = useState(false);
  const [managedDirectoryIsCustom, setManagedDirectoryIsCustom] = useState(
    () => !!getSavedManagedDirectory(),
  );
  const [loadError, setLoadError] = useState("");

  const cardBg = useColorModeValue(
    liquidGlassEnabled ? "rgba(255,255,255,0.28)" : "whiteAlpha.800",
    liquidGlassEnabled ? "rgba(20,20,24,0.38)" : "blackAlpha.400",
  );
  const borderColor = useColorModeValue("blackAlpha.200", "whiteAlpha.200");
  const mutedColor = useColorModeValue("gray.600", "whiteAlpha.700");
  const pathBoxBg = useColorModeValue("blackAlpha.50", "whiteAlpha.100");
  const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  const refreshStatus = useCallback(async (directory?: string | null) => {
    try {
      const installDirectory = directory === undefined ? getSavedManagedDirectory() : directory;
      const next = await invoke<PlayerStatus>("get_hongguo_player_status", {
        installDirectory,
      });
      setStatus(next);
    } catch (error) {
      setLoadError(String(error));
    }
  }, []);

  const selectManagedDirectory = async () => {
    if (isSelectingDirectory || isInstalling) return;
    setIsSelectingDirectory(true);
    try {
      const selected = await invoke<string | null>("select_hongguo_player_directory");
      if (!selected) return;
      localStorage.setItem(MANAGED_DIRECTORY_KEY, selected);
      setManagedDirectoryIsCustom(true);
      await refreshStatus(selected);
      toast({
        title: "红果管理目录已更改",
        description: "旧目录中的文件没有移动或删除。",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: "选择管理目录失败",
        description: String(error),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setIsSelectingDirectory(false);
    }
  };

  const resetManagedDirectory = async () => {
    try {
      localStorage.removeItem(MANAGED_DIRECTORY_KEY);
      setManagedDirectoryIsCustom(false);
      await refreshStatus(null);
    } catch {
      toast({
        title: "恢复默认目录失败",
        status: "error",
        duration: 2500,
        isClosable: true,
      });
    }
  };

  const checkLatest = useCallback(async () => {
    setIsChecking(true);
    setLoadError("");
    try {
      const release = await invoke<PlayerRelease>("check_hongguo_player_update");
      setLatest(release);
    } catch (error) {
      setLoadError(String(error));
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    try {
      setManualPath(localStorage.getItem(PLAYER_PATH_KEY) ?? "");
    } catch {
      setManualPath("");
    }
    void refreshStatus();
    if (isDesktop) void checkLatest();
  }, [checkLatest, isDesktop, refreshStatus]);

  const selectExistingPlayer = async () => {
    if (isSelecting) return;
    setIsSelecting(true);
    try {
      const selected = await invoke<string | null>("select_executable_file");
      if (!selected) return;
      setManualPath(selected);
      localStorage.setItem(PLAYER_PATH_KEY, selected);
      toast({
        title: "已选择本机播放器",
        status: "success",
        duration: 2000,
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: "选择播放器失败",
        description: String(error),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
    } finally {
      setIsSelecting(false);
    }
  };

  const installUpdate = async () => {
    if (!latest || isInstalling) return;
    if (
      !latest.sha256Available &&
      !window.confirm(
        "GitHub 没有为此发行包提供 SHA-256 摘要。工具箱仍会只从 GitHub 官方 HTTPS 发行地址下载，但无法进行独立摘要校验。要继续吗？",
      )
    ) {
      return;
    }

    setIsInstalling(true);
    try {
      const result = await invoke<PlayerInstallResult>("install_hongguo_player_update", {
        version: latest.version,
        installDirectory: status?.installDirectory ?? null,
      });
      setManualPath("");
      try {
        localStorage.removeItem(PLAYER_PATH_KEY);
      } catch {
        // The managed install remains usable even if browser storage is unavailable.
      }
      await refreshStatus();
      toast({
        title: `红果播放器 ${result.version} 已就绪`,
        description: result.checksumVerified ? "安装包摘要校验通过" : "下载来源为 GitHub 官方 HTTPS 发行页",
        status: "success",
        duration: 3000,
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: "下载或安装失败",
        description: String(error),
        status: "error",
        duration: 4000,
        isClosable: true,
      });
    } finally {
      setIsInstalling(false);
    }
  };

  const launchPlayer = async () => {
    const playerPath = status?.executablePath || manualPath;
    if (!playerPath || isLaunching) return;
    setIsLaunching(true);
    try {
      await invoke("launch_game", { gamePath: playerPath });
      toast({
        title: "已启动红果短剧播放器",
        status: "success",
        duration: 2000,
        isClosable: true,
      });
    } catch (error) {
      toast({
        title: "启动失败",
        description: String(error),
        status: "error",
        duration: 3500,
        isClosable: true,
      });
    } finally {
      setIsLaunching(false);
    }
  };

  const openExternalRelease = async () => {
    try {
      await open(RELEASE_URL);
    } catch {
      window.open(RELEASE_URL, "_blank", "noopener,noreferrer");
    }
  };

  const useManagedPlayer = () => {
    setManualPath("");
    try {
      localStorage.removeItem(PLAYER_PATH_KEY);
    } catch {
      // Keep the in-memory selection usable for this session.
    }
  };

  const installedVersion = status?.installedVersion;
  const currentPlayerPath = manualPath || status?.executablePath;
  const updateAvailable =
    !!latest &&
    (!installedVersion || compareVersions(latest.version, installedVersion) > 0);

  return (
    <VStack align="stretch" spacing={5} pt={8} px={1}>
      <PageHeader title="红果短剧" />

      <LiquidGlassCard
        p={{ base: 5, md: 7 }}
        bg={cardBg}
        borderColor={borderColor}
        backdropFilter={liquidGlassEnabled ? `blur(${liquidGlassBlur}px)` : "none"}
        sx={{
          WebkitBackdropFilter: liquidGlassEnabled ? `blur(${liquidGlassBlur}px)` : "none",
        }}
      >
        <VStack align="stretch" spacing={5}>
          <Flex justify="space-between" align={{ base: "start", md: "center" }} gap={4} wrap="wrap">
            <Box>
              <HStack spacing={2} mb={2}>
                <Text fontSize="xl" fontWeight="700" color={adaptive.text}>
                  短剧播放器
                </Text>
                <Badge colorScheme={manualPath ? "blue" : installedVersion ? "green" : "gray"}>
                  {manualPath
                    ? "已选择外部版本"
                    : installedVersion
                      ? `工具箱托管 ${installedVersion}`
                      : "尚未安装"}
                </Badge>
                {latest && !updateAvailable && installedVersion && (
                  <Badge colorScheme="green">工具箱安装包已是当前正式版</Badge>
                )}
                {updateAvailable && (
                  <Badge colorScheme="orange">工具箱可备用安装 {latest?.version}</Badge>
                )}
              </HStack>
            </Box>
            <HStack wrap="wrap">
              <Button
                leftIcon={<Play size={16} />}
                color={getContrastTextColor()}
                bg={getActiveColor()}
                _hover={{ filter: "brightness(1.08)" }}
                onClick={launchPlayer}
                isDisabled={!currentPlayerPath || !isDesktop}
                isLoading={isLaunching}
              >
                启动播放器
              </Button>
              <Button
                leftIcon={<RefreshCw size={16} />}
                variant="outline"
                onClick={checkLatest}
                isLoading={isChecking}
                isDisabled={!isDesktop || isInstalling}
              >
                检查更新
              </Button>
            </HStack>
          </Flex>

          <Box
            p={4}
            borderRadius="8px"
            border="1px solid"
            borderColor={borderColor}
            bg={pathBoxBg}
          >
            <Flex justify="space-between" align="center" gap={3} wrap="wrap">
              <Box flex="1" minW={0}>
                <Text fontSize="sm" color={mutedColor} mb={2}>
                  工具箱管理目录
                </Text>
                <Code
                  display="block"
                  whiteSpace="normal"
                  wordBreak="break-all"
                  color={adaptive.text}
                  bg="transparent"
                >
                  {status?.installDirectory || "正在读取本机管理目录…"}
                </Code>
              </Box>
              <HStack>
                {managedDirectoryIsCustom && (
                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={<RotateCcw size={15} />}
                    onClick={resetManagedDirectory}
                    isDisabled={isInstalling || isSelectingDirectory}
                  >
                    恢复默认
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<FolderOpen size={15} />}
                  onClick={selectManagedDirectory}
                  isLoading={isSelectingDirectory}
                  isDisabled={!isDesktop || isInstalling}
                >
                  选择目录
                </Button>
              </HStack>
            </Flex>
          </Box>

          {latest && (
            <HStack justify="space-between" align="center" wrap="wrap">
              <Text fontSize="sm" color={mutedColor}>
                最新官方版本 {latest.version}
                {latest.assetSize ? ` · ${formatBytes(latest.assetSize)}` : " · 安装包大小未知"}
              </Text>
              <Button
                size="sm"
                leftIcon={updateAvailable ? <Download size={15} /> : <Check size={15} />}
                colorScheme={updateAvailable ? "blue" : "green"}
                variant={updateAvailable ? "solid" : "outline"}
                onClick={installUpdate}
                isLoading={isInstalling}
                isDisabled={!isDesktop || !updateAvailable}
              >
                {installedVersion ? "工具箱备用更新：下载并切换版本" : "工具箱备用安装"}
              </Button>
            </HStack>
          )}

          {!latest && loadError && (
            <Alert status="warning" borderRadius="8px">
              <AlertIcon />
              <AlertDescription>{loadError}</AlertDescription>
            </Alert>
          )}

          {latest && !latest.sha256Available && (
            <Alert status="warning" borderRadius="8px">
              <AlertIcon as={ShieldAlert} />
              <AlertDescription>
                当前发行包没有 GitHub SHA-256 摘要。工具箱会限制下载体积并核对 ZIP 内容；安装前会再次提醒这一点。
              </AlertDescription>
            </Alert>
          )}

          {!isDesktop && (
            <Alert status="info" borderRadius="8px">
              <AlertIcon />
              <AlertDescription>
                下载、解压和启动只在乱枝工具箱桌面程序中可用；此页面预览不执行外部程序。
              </AlertDescription>
            </Alert>
          )}

          <HStack spacing={3} wrap="wrap">
            {manualPath && status?.executablePath && (
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<RotateCcw size={15} />}
                onClick={useManagedPlayer}
              >
                使用工具箱版本
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<ExternalLink size={15} />}
              onClick={openExternalRelease}
            >
              官方发布页（手动备用）
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<FolderOpen size={15} />}
              onClick={selectExistingPlayer}
              isLoading={isSelecting}
              isDisabled={!isDesktop}
            >
              选择已有版本
            </Button>
          </HStack>

          {manualPath && (
            <Text fontSize="xs" color={mutedColor} wordBreak="break-all">
              当前优先启动的外部程序：{manualPath}
            </Text>
          )}

          <Text fontSize="xs" color={mutedColor}>
            若在官方页面手动下载全新副本，请选 Windows ZIP；单独的 Windows EXE 是播放器本体更新使用的文件。
          </Text>

          <Text fontSize="xs" color={mutedColor}>
            红果播放器由第三方作者维护，与红果官方无隶属关系。播放器本体更新只替换当前副本的主程序；工具箱备用更新写入另一个版本目录，不会覆盖正在运行或外部选择的程序。
          </Text>
        </VStack>
      </LiquidGlassCard>
    </VStack>
  );
}
