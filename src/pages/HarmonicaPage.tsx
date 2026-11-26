import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  FormControl,
  FormLabel,
  HStack,
  IconButton,
  Input,
  NumberInput,
  NumberInputField,
  Radio,
  RadioGroup,
  Select,
  SimpleGrid,
  Slider,
  SliderFilledTrack,
  SliderThumb,
  SliderTrack,
  Spinner,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Text,
  Textarea,
  VStack,
  useColorModeValue,
  useToast,
} from "@chakra-ui/react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  AudioLines,
  Download,
  FileDown,
  FileMusic,
  FolderOpen,
  Headphones,
  ListMusic,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type ReportCounter = {
  id: string;
  value: number;
};

type ConversionReport = {
  title: string;
  grade: string;
  playability: number;
  transpose: number;
  sourceNotes: number;
  audibleNotes: number;
  dropped: number;
  folded: number;
  merged: number;
  shifted: number;
  modifierEvents: number;
  exclusiveSwaps: number;
  effectiveCeilingNps: number;
  p95Nps: number;
  profileVerifiedInGame: boolean;
  counters: ReportCounter[];
};

type ConversionResult = {
  report: ConversionReport;
  notation: string;
};

type LibrarySong = {
  path: string;
  name: string;
  isAvailable: boolean;
  lastOpenedUtc: unknown;
};

type ExportTarget = "jianpu-hsq" | "hscore-json" | "hscore-csv";
type BusyAction =
  | "library"
  | "convert"
  | "preview"
  | "export"
  | "profile"
  | "simulate"
  | null;

type HarmonicaOptions = {
  speed: number;
  timingProfile: string;
  transpose: number | null;
  reduction: string;
};

type SavedSettings = Pick<
  HarmonicaOptions,
  "speed" | "timingProfile" | "transpose" | "reduction"
>;

type QueueSong = Pick<LibrarySong, "path" | "name">;

const SETTINGS_KEY = "luanzhi.harmonica.settings.v1";
const EXPORT_TARGETS: Array<{
  id: ExportTarget;
  label: string;
  extension: string;
  filter: string;
}> = [
  { id: "jianpu-hsq", label: "口琴简谱", extension: "hsq", filter: "口琴简谱" },
  {
    id: "hscore-json",
    label: "时间轴 JSON",
    extension: "hscore.json",
    filter: "HarmonicaScript JSON",
  },
  {
    id: "hscore-csv",
    label: "时间轴 CSV",
    extension: "hscore.csv",
    filter: "HarmonicaScript CSV",
  },
];

const COUNTER_LABELS: Record<string, string> = {
  "track.select.droppedTrack": "未采用音轨",
  "track.select.droppedPercussion": "忽略打击乐",
  "reduce.chords.collapsed": "和弦合并",
  "reduce.chords.rolled": "和弦拆分",
  "reduce.monophony.truncated": "复音裁剪",
  "reduce.dropShort.dropped": "短音符舍弃",
  "reduce.smoothMelody.promoted": "旋律音提升",
  "reduce.smoothMelody.dropped": "旋律修整舍弃",
  "fit.search.candidates": "评估移调方案",
  "sched.articulate.clamped": "时值修正",
  "sched.articulate.shifted": "音符移位",
  "sched.articulate.merged": "时序合并",
  "sched.articulate.dropped": "时序舍弃",
  "sched.breath.inserted": "换气间隔",
  "emit.holdCaps.keySplits": "按键时长拆分",
  "emit.holdCaps.modifierBreaks": "修饰键断点",
};

function fileName(path: string) {
  return path.split(/[\\/]/).pop() || path;
}

function fileStem(path: string) {
  return fileName(path).replace(/\.[^.]+$/, "");
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function readSavedSettings(): SavedSettings {
  const defaults: SavedSettings = {
    speed: 1,
    timingProfile: "df.reference",
    transpose: null,
    reduction: "Highest",
  };

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<SavedSettings>;
    return {
      speed:
        typeof saved.speed === "number" && saved.speed >= 0.25 && saved.speed <= 2
          ? saved.speed
          : defaults.speed,
      timingProfile:
        saved.timingProfile === "df.reference" || saved.timingProfile === "df.conservative"
          ? saved.timingProfile
          : defaults.timingProfile,
      transpose:
        typeof saved.transpose === "number" &&
        Number.isInteger(saved.transpose) &&
        saved.transpose >= -24 &&
        saved.transpose <= 24
          ? saved.transpose
          : null,
      reduction:
        saved.reduction === "Highest" ||
        saved.reduction === "Lowest" ||
        saved.reduction === "Loudest" ||
        saved.reduction === "TrackPriority"
          ? saved.reduction
          : defaults.reduction,
    };
  } catch {
    return defaults;
  }
}

function StatValue({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  const secondary = useColorModeValue("gray.600", "gray.400");
  return (
    <Box minW={0}>
      <Text color={secondary} fontSize="xs">
        {label}
      </Text>
      <Text fontSize="lg" fontWeight="semibold" overflowWrap="anywhere">
        {value}
      </Text>
      {hint && (
        <Text color={secondary} fontSize="xs">
          {hint}
        </Text>
      )}
    </Box>
  );
}

export default function HarmonicaPage() {
  const [librarySongs, setLibrarySongs] = useState<LibrarySong[]>([]);
  const [search, setSearch] = useState("");
  const [midiPath, setMidiPath] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueSong[]>([]);
  const [currentQueuePath, setCurrentQueuePath] = useState<string | null>(null);
  const [loopQueue, setLoopQueue] = useState(true);
  const [settings, setSettings] = useState<SavedSettings>(readSavedSettings);
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  const [simulation, setSimulation] = useState<string | null>(null);
  const [profileDump, setProfileDump] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [exportTarget, setExportTarget] = useState<ExportTarget>("jianpu-hsq");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playWhenReadyRef = useRef(false);
  const toast = useToast();

  const surface = useColorModeValue("rgba(255,255,255,0.86)", "rgba(17,17,17,0.88)");
  const surfaceBorder = useColorModeValue("blackAlpha.200", "whiteAlpha.200");
  const subText = useColorModeValue("gray.600", "gray.400");
  const inset = useColorModeValue("blackAlpha.50", "whiteAlpha.50");
  const speedIsValid =
    Number.isFinite(settings.speed) && settings.speed >= 0.25 && settings.speed <= 2;
  const selectedSong = librarySongs.find((song) => song.path === midiPath) ?? null;
  const currentQueueIndex = queue.findIndex((song) => song.path === currentQueuePath);
  const visibleSongs = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return librarySongs.filter(
      (song) =>
        !query ||
        song.name.toLocaleLowerCase().includes(query) ||
        song.path.toLocaleLowerCase().includes(query),
    );
  }, [librarySongs, search]);
  const options: HarmonicaOptions = {
    speed: settings.speed,
    timingProfile: settings.timingProfile,
    transpose: settings.transpose,
    reduction: settings.reduction,
  };

  const refreshLibrary = useCallback(async () => {
    setLibraryLoading(true);
    try {
      const songs = await invoke<LibrarySong[]>("harmonica_library_list");
      setLibrarySongs(songs);
      setMidiPath((current) => {
        if (current && songs.some((song) => song.path === current)) return current;
        return songs.find((song) => song.isAvailable)?.path ?? null;
      });
      setError(null);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Settings are a convenience; conversion remains usable when storage is unavailable.
    }
  }, [settings]);

  const invalidateDerived = () => {
    setResult(null);
    setPreviewPath(null);
    setPreviewFor(null);
    setSimulation(null);
    setProfileDump(null);
    setIsPlaying(false);
  };

  const updateSetting = <K extends keyof SavedSettings>(key: K, value: SavedSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    invalidateDerived();
  };

  const addFiles = async () => {
    try {
      const selected = await open({
        title: "添加 MIDI 曲目",
        multiple: true,
        filters: [{ name: "MIDI 文件", extensions: ["mid", "midi"] }],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      setBusy("library");
      setError(null);
      const added = await invoke<LibrarySong[]>("harmonica_library_add_paths", { paths });
      await refreshLibrary();
      const firstAvailable = added.find((song) => song.isAvailable);
      if (firstAvailable) {
        setMidiPath(firstAvailable.path);
        setCurrentQueuePath(firstAvailable.path);
        invalidateDerived();
      }
      toast({
        title: `已加入 ${added.length} 首 MIDI`,
        status: "success",
        duration: 2200,
        isClosable: true,
      });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  };

  const addFolder = async () => {
    try {
      const selected = await open({
        title: "扫描 MIDI 曲库文件夹",
        directory: true,
        multiple: false,
      });
      if (typeof selected !== "string") return;
      setBusy("library");
      setError(null);
      const added = await invoke<number>("harmonica_library_add_folder", {
        folderPath: selected,
      });
      await refreshLibrary();
      toast({
        title: added > 0 ? `已扫描并加入 ${added} 首 MIDI` : "该文件夹内没有可用 MIDI",
        status: added > 0 ? "success" : "info",
        duration: 2500,
        isClosable: true,
      });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  };

  const selectSong = async (song: LibrarySong) => {
    if (!song.isAvailable) return;
    setMidiPath(song.path);
    setCurrentQueuePath(song.path);
    invalidateDerived();
    setError(null);
    try {
      await invoke("harmonica_library_add_paths", { paths: [song.path] });
      await refreshLibrary();
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const removeSong = async (song: LibrarySong) => {
    try {
      await invoke("harmonica_library_remove", { path: song.path });
      if (midiPath === song.path) {
        setMidiPath(null);
        invalidateDerived();
      }
      setQueue((current) => current.filter((item) => item.path !== song.path));
      if (currentQueuePath === song.path) {
        setCurrentQueuePath(null);
        setPreviewPath(null);
        setPreviewFor(null);
      }
      await refreshLibrary();
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const addToQueue = (song: LibrarySong) => {
    if (!song.isAvailable) return;
    setQueue((current) =>
      current.some((item) => item.path === song.path)
        ? current
        : [...current, { path: song.path, name: song.name }],
    );
    setCurrentQueuePath((current) => current ?? song.path);
    toast({ title: "已加入试听队列", status: "success", duration: 1800, isClosable: true });
  };

  const generatePreview = async (path: string, autoplay = false) => {
    if (!speedIsValid || busy) return;
    setBusy("preview");
    setError(null);
    playWhenReadyRef.current = autoplay;
    try {
      const generated = await invoke<string>("harmonica_render_audition", {
        midiPath: path,
        options,
      });
      setPreviewPath(generated);
      setPreviewFor(path);
      setMidiPath(path);
      setCurrentQueuePath(path);
      setSimulation(null);
    } catch (reason) {
      playWhenReadyRef.current = false;
      setError(errorText(reason));
      setIsPlaying(false);
    } finally {
      setBusy(null);
    }
  };

  const handlePlay = async () => {
    const target = currentQueuePath ?? midiPath;
    if (!target) return;
    if (previewPath && previewFor === target) {
      try {
        await audioRef.current?.play();
      } catch (reason) {
        setError(errorText(reason));
      }
      return;
    }
    await generatePreview(target, true);
  };

  const moveQueue = async (direction: -1 | 1) => {
    if (queue.length === 0) {
      const song = librarySongs.find((item) => item.path === midiPath && item.isAvailable);
      if (song) addToQueue(song);
      return;
    }
    const currentIndex = Math.max(0, currentQueueIndex);
    let nextIndex = currentIndex + direction;
    if (nextIndex < 0) nextIndex = loopQueue ? queue.length - 1 : 0;
    if (nextIndex >= queue.length) nextIndex = loopQueue ? 0 : queue.length - 1;
    const next = queue[nextIndex];
    if (!next) return;
    await generatePreview(next.path, true);
  };

  const playNextOnEnd = async () => {
    setIsPlaying(false);
    if (queue.length < 2) {
      if (queue.length === 1 && loopQueue) await generatePreview(queue[0].path, true);
      return;
    }
    const nextIndex =
      currentQueueIndex >= queue.length - 1
        ? loopQueue
          ? 0
          : -1
        : currentQueueIndex + 1;
    if (nextIndex >= 0) await generatePreview(queue[nextIndex].path, true);
  };

  const convert = async () => {
    if (!midiPath || !speedIsValid || busy) return;
    setBusy("convert");
    setError(null);
    setSimulation(null);
    setProfileDump(null);
    try {
      const converted = await invoke<ConversionResult>("harmonica_convert", {
        midiPath,
        options,
      });
      setResult(converted);
      setActiveTab(2);
    } catch (reason) {
      setError(errorText(reason));
      setResult(null);
    } finally {
      setBusy(null);
    }
  };

  const exportFile = async () => {
    if (!midiPath || busy) return;
    const target = EXPORT_TARGETS.find((item) => item.id === exportTarget)!;
    try {
      const path = await save({
        title: `导出${target.label}`,
        defaultPath: `${fileStem(result?.report.title || midiPath)}.${target.extension}`,
        filters: [{ name: target.filter, extensions: [target.extension.split(".").at(-1)!] }],
      });
      if (!path) return;
      setBusy("export");
      setError(null);
      await invoke("harmonica_export", {
        midiPath,
        outputPath: path,
        target: exportTarget,
        options,
      });
      toast({
        title: `${target.label}已导出`,
        status: "success",
        duration: 2200,
        isClosable: true,
      });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  };

  const loadProfile = async () => {
    setBusy("profile");
    setError(null);
    try {
      const text = await invoke<string>("harmonica_profile_dump", {
        timingProfile: settings.timingProfile,
      });
      setProfileDump(text);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  };

  const runSimulation = async () => {
    if (!midiPath || busy) return;
    setBusy("simulate");
    setError(null);
    try {
      const text = await invoke<string>("harmonica_simulate", { midiPath, options });
      setSimulation(text);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(null);
    }
  };

  const secondary = subText;
  const report = result?.report;
  const auditionMatchesOptions = settings.reduction === "Highest";
  const activeSong =
    queue.find((song) => song.path === currentQueuePath) ??
    librarySongs.find((song) => song.path === midiPath) ??
    null;

  return (
    <Box pt={6} pb={8}>
      <HStack justify="space-between" align="start" spacing={4} mb={5} wrap="wrap">
        <Box minW={0}>
          <HStack spacing={2} mb={1}>
            <AudioLines size={20} />
            <Text fontSize="xl" fontWeight="semibold">
              游戏口琴
            </Text>
            <Badge colorScheme="green" variant="subtle">
              桌面版
            </Badge>
          </HStack>
          <Text color={secondary} fontSize="sm">
            曲库、转换分析、乐谱与试听统一在乱枝工具箱内完成
          </Text>
        </Box>
        <HStack spacing={2}>
          <Button
            size="sm"
            variant="outline"
            leftIcon={busy === "library" ? <Spinner size="xs" /> : <RefreshCw size={15} />}
            onClick={() => void refreshLibrary()}
            isDisabled={busy !== null}
          >
            刷新曲库
          </Button>
          <Button
            size="sm"
            leftIcon={<FolderOpen size={15} />}
            onClick={() => void addFiles()}
            isDisabled={busy !== null}
          >
            添加 MIDI
          </Button>
        </HStack>
      </HStack>

      {error && (
        <Alert status="error" borderRadius="md" alignItems="start" mb={4}>
          <AlertIcon />
          <Text overflowWrap="anywhere">{error}</Text>
        </Alert>
      )}

      <Tabs index={activeTab} onChange={setActiveTab} variant="enclosed" colorScheme="green">
        <TabList overflowX="auto" whiteSpace="nowrap" borderColor={surfaceBorder}>
          <Tab>曲库</Tab>
          <Tab>转换</Tab>
          <Tab>分析与乐谱</Tab>
          <Tab>试听与导出</Tab>
        </TabList>
        <TabPanels>
          <TabPanel px={0} pt={5}>
            <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={5} alignItems="start">
              <Box
                p={4}
                border="1px solid"
                borderColor={surfaceBorder}
                borderRadius="md"
                bg={surface}
              >
                <HStack justify="space-between" mb={4} wrap="wrap">
                  <HStack>
                    <ListMusic size={18} />
                    <Text fontWeight="semibold">本地曲库</Text>
                    <Badge variant="subtle">{librarySongs.length}</Badge>
                  </HStack>
                  <Button
                    size="xs"
                    variant="outline"
                    leftIcon={<FolderOpen size={14} />}
                    onClick={() => void addFolder()}
                    isDisabled={busy !== null}
                  >
                    扫描文件夹
                  </Button>
                </HStack>

                <Box position="relative" mb={3}>
                  <Box position="absolute" left={3} top="50%" transform="translateY(-50%)" color={subText}>
                    <Search size={15} />
                  </Box>
                  <Input
                    pl={9}
                    size="sm"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索曲名或路径"
                    aria-label="搜索本地曲库"
                  />
                </Box>

                <VStack align="stretch" spacing={2} maxH="520px" overflowY="auto">
                  {libraryLoading ? (
                    <HStack justify="center" py={8}>
                      <Spinner size="sm" />
                      <Text color={subText} fontSize="sm">读取曲库</Text>
                    </HStack>
                  ) : visibleSongs.length === 0 ? (
                    <VStack py={8} color={subText} spacing={2}>
                      <FileMusic size={25} />
                      <Text fontSize="sm">
                        {search ? "没有匹配的 MIDI" : "曲库为空，添加 MIDI 文件或扫描文件夹"}
                      </Text>
                    </VStack>
                  ) : (
                    visibleSongs.map((song) => (
                      <HStack
                        key={song.path}
                        p={2}
                        spacing={2}
                        border="1px solid"
                        borderColor={song.path === midiPath ? "green.400" : surfaceBorder}
                        borderRadius="md"
                        bg={song.path === midiPath ? inset : "transparent"}
                        minW={0}
                      >
                        <Button
                          variant="ghost"
                          flex={1}
                          minW={0}
                          justifyContent="flex-start"
                          textAlign="left"
                          leftIcon={<FileMusic size={16} />}
                          onClick={() => void selectSong(song)}
                          isDisabled={!song.isAvailable || busy !== null}
                        >
                          <Box minW={0} textAlign="left">
                            <Text noOfLines={1} title={song.path} fontSize="sm">
                              {song.name}
                            </Text>
                            <Text noOfLines={1} color={subText} fontSize="xs" fontWeight="normal">
                              {song.path}
                            </Text>
                          </Box>
                        </Button>
                        {!song.isAvailable && (
                          <Badge colorScheme="orange" flexShrink={0}>已移走</Badge>
                        )}
                        <IconButton
                          aria-label="加入试听队列"
                          title="加入试听队列"
                          icon={<Headphones size={15} />}
                          size="sm"
                          variant="ghost"
                          isDisabled={!song.isAvailable || busy !== null}
                          onClick={() => addToQueue(song)}
                        />
                        <IconButton
                          aria-label="从曲库移除"
                          title="从曲库移除"
                          icon={<X size={15} />}
                          size="sm"
                          variant="ghost"
                          onClick={() => void removeSong(song)}
                        />
                      </HStack>
                    ))
                  )}
                </VStack>
              </Box>

              <VStack align="stretch" spacing={4}>
                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack spacing={2} mb={3}>
                    <FileMusic size={18} />
                    <Text fontWeight="semibold">当前曲目</Text>
                  </HStack>
                  {selectedSong ? (
                    <>
                      <Text fontWeight="medium" noOfLines={1} title={selectedSong.path}>
                        {selectedSong.name}
                      </Text>
                      <Text color={subText} fontSize="xs" overflowWrap="anywhere" mt={1}>
                        {selectedSong.path}
                      </Text>
                      <HStack mt={4} wrap="wrap">
                        <Button
                          size="sm"
                          leftIcon={<SlidersHorizontal size={15} />}
                          onClick={() => setActiveTab(1)}
                        >
                          设置并转换
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Headphones size={15} />}
                          onClick={() => {
                            addToQueue(selectedSong);
                            setActiveTab(3);
                          }}
                        >
                          加入试听
                        </Button>
                      </HStack>
                    </>
                  ) : (
                    <Text color={subText} fontSize="sm">
                      选择曲库中的 MIDI 文件，或使用上方按钮添加曲目。
                    </Text>
                  )}
                </Box>

                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack justify="space-between" mb={3}>
                    <HStack spacing={2}>
                      <Headphones size={18} />
                      <Text fontWeight="semibold">试听队列</Text>
                    </HStack>
                    <HStack spacing={2}>
                      <Checkbox
                        size="sm"
                        isChecked={loopQueue}
                        onChange={(event) => setLoopQueue(event.target.checked)}
                      >
                        循环
                      </Checkbox>
                      <IconButton
                        aria-label="清空试听队列"
                        title="清空试听队列"
                        icon={<Trash2 size={15} />}
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setQueue([]);
                          setCurrentQueuePath(null);
                          setIsPlaying(false);
                        }}
                      />
                    </HStack>
                  </HStack>
                  {queue.length === 0 ? (
                    <Text color={subText} fontSize="sm">
                      从曲库的耳机按钮加入曲目。
                    </Text>
                  ) : (
                    <VStack align="stretch" spacing={1} maxH="250px" overflowY="auto">
                      {queue.map((song, index) => (
                        <HStack
                          key={song.path}
                          px={2}
                          py={1}
                          borderRadius="sm"
                          bg={song.path === currentQueuePath ? inset : "transparent"}
                          minW={0}
                        >
                          <Button
                            flex={1}
                            minW={0}
                            size="sm"
                            variant="ghost"
                            justifyContent="flex-start"
                            leftIcon={<Text as="span" fontSize="xs">{index + 1}</Text>}
                            onClick={() => void generatePreview(song.path, true)}
                          >
                            <Text noOfLines={1}>{song.name}</Text>
                          </Button>
                          <IconButton
                            aria-label="从试听队列移除"
                            title="从试听队列移除"
                            size="xs"
                            variant="ghost"
                            icon={<X size={13} />}
                            onClick={() =>
                              setQueue((current) => current.filter((item) => item.path !== song.path))
                            }
                          />
                        </HStack>
                      ))}
                    </VStack>
                  )}
                </Box>
              </VStack>
            </SimpleGrid>
          </TabPanel>

          <TabPanel px={0} pt={5}>
            <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={5} alignItems="start">
              <VStack align="stretch" spacing={4}>
                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack spacing={2} mb={3}>
                    <SlidersHorizontal size={18} />
                    <Text fontWeight="semibold">转换设置</Text>
                  </HStack>
                  <Text fontSize="sm" fontWeight="medium" noOfLines={1} mb={4}>
                    {selectedSong?.name ?? "尚未选择 MIDI 文件"}
                  </Text>

                  <FormControl mb={5}>
                    <FormLabel fontSize="sm">演奏速度</FormLabel>
                    <HStack>
                      <Slider
                        aria-label="演奏速度"
                        min={0.25}
                        max={2}
                        step={0.05}
                        value={settings.speed}
                        onChange={(value) => updateSetting("speed", value)}
                        isDisabled={busy !== null}
                      >
                        <SliderTrack>
                          <SliderFilledTrack />
                        </SliderTrack>
                        <SliderThumb />
                      </Slider>
                      <NumberInput
                        w="96px"
                        min={0.25}
                        max={2}
                        step={0.05}
                        precision={2}
                        value={settings.speed}
                        onChange={(_, value) =>
                          Number.isFinite(value) && updateSetting("speed", value)
                        }
                        isDisabled={busy !== null}
                        aria-label="演奏速度数值"
                      >
                        <NumberInputField />
                      </NumberInput>
                      <Text fontSize="sm" flexShrink={0}>倍</Text>
                    </HStack>
                  </FormControl>

                  <FormControl mb={5}>
                    <FormLabel fontSize="sm">时序方案</FormLabel>
                    <Select
                      value={settings.timingProfile}
                      onChange={(event) => updateSetting("timingProfile", event.target.value)}
                      isDisabled={busy !== null}
                    >
                      <option value="df.reference">标准时序</option>
                      <option value="df.conservative">保守时序</option>
                    </Select>
                  </FormControl>

                  <FormControl mb={5}>
                    <FormLabel fontSize="sm">移调</FormLabel>
                    <RadioGroup
                      value={settings.transpose === null ? "auto" : "manual"}
                      onChange={(value) =>
                        updateSetting(
                          "transpose",
                          value === "auto" ? null : (settings.transpose ?? 0),
                        )
                      }
                    >
                      <HStack spacing={5} wrap="wrap">
                        <Radio value="auto">自动搜索</Radio>
                        <Radio value="manual">手动指定</Radio>
                      </HStack>
                    </RadioGroup>
                    {settings.transpose !== null && (
                      <HStack mt={3} maxW="230px">
                        <NumberInput
                          min={-24}
                          max={24}
                          value={settings.transpose}
                          onChange={(_, value) =>
                            Number.isInteger(value) &&
                            value >= -24 &&
                            value <= 24 &&
                            updateSetting("transpose", value)
                          }
                          isDisabled={busy !== null}
                          aria-label="手动移调半音数"
                        >
                          <NumberInputField />
                        </NumberInput>
                        <Text color={subText} fontSize="sm" whiteSpace="nowrap">
                          半音（负数降调）
                        </Text>
                      </HStack>
                    )}
                  </FormControl>

                  <FormControl>
                    <FormLabel fontSize="sm">复音处理</FormLabel>
                    <Select
                      value={settings.reduction}
                      onChange={(event) => updateSetting("reduction", event.target.value)}
                      isDisabled={busy !== null}
                    >
                      <option value="Highest">保留最高音</option>
                      <option value="Lowest">保留最低音</option>
                      <option value="Loudest">保留最响音</option>
                      <option value="TrackPriority">按音轨优先级</option>
                    </Select>
                  </FormControl>

                  {!auditionMatchesOptions && (
                    <Alert status="warning" mt={4} borderRadius="md" alignItems="start">
                      <AlertIcon />
                      <Text fontSize="sm">
                        当前复音策略可用于分析和导出；引擎试听仅支持“保留最高音”，请切回该策略后生成一致的试听。
                      </Text>
                    </Alert>
                  )}
                </Box>

                <HStack wrap="wrap">
                  <Button
                    leftIcon={busy === "convert" ? <Spinner size="sm" /> : <Music2 size={16} />}
                    onClick={() => void convert()}
                    isDisabled={!midiPath || !speedIsValid || busy !== null}
                  >
                    {busy === "convert" ? "分析转换中" : "转换并分析"}
                  </Button>
                  <Button
                    variant="outline"
                    leftIcon={<Headphones size={16} />}
                    onClick={() => {
                      if (!midiPath) return;
                      const song = librarySongs.find((item) => item.path === midiPath);
                      if (song) addToQueue(song);
                      void generatePreview(midiPath);
                      setActiveTab(3);
                    }}
                    isDisabled={!midiPath || !auditionMatchesOptions || busy !== null}
                  >
                    生成试听
                  </Button>
                </HStack>
              </VStack>

              <VStack align="stretch" spacing={4}>
                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack spacing={2} mb={3}>
                    <Activity size={18} />
                    <Text fontWeight="semibold">处理流程</Text>
                  </HStack>
                  <VStack align="stretch" spacing={2}>
                    {[
                      ["MIDI 读取", "读取曲目元信息与音符"],
                      ["复音整理", "按当前策略处理同时发声的音符"],
                      ["移调搜索", "自动寻找适合口琴音域的方案"],
                      ["时序编排", "应用速度与时序方案"],
                      ["乐谱生成", "输出简谱并提供离线试听"],
                    ].map(([title, detail], index) => (
                      <HStack key={title} p={2} bg={inset} borderRadius="sm" align="start">
                        <Badge colorScheme="green">{index + 1}</Badge>
                        <Box minW={0}>
                          <Text fontSize="sm" fontWeight="medium">{title}</Text>
                          <Text color={subText} fontSize="xs">{detail}</Text>
                        </Box>
                      </HStack>
                    ))}
                  </VStack>
                </Box>

                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <Text fontWeight="semibold" mb={2}>方案说明</Text>
                  <Text color={subText} fontSize="sm" lineHeight="1.7">
                    自动移调由引擎搜索；手动移调范围为 ±24 个半音。参数保存在当前工具箱用户配置中，原 MIDI 文件不搬动、不改写。
                  </Text>
                </Box>
              </VStack>
            </SimpleGrid>
          </TabPanel>

          <TabPanel px={0} pt={5}>
            {!report ? (
              <Box
                p={8}
                border="1px solid"
                borderColor={surfaceBorder}
                borderRadius="md"
                bg={surface}
                textAlign="center"
              >
                <Text color={subText}>选择曲目并执行“转换并分析”后，这里会显示报告与简谱。</Text>
                <Button mt={4} size="sm" onClick={() => setActiveTab(1)} leftIcon={<SlidersHorizontal size={15} />}>
                  前往转换
                </Button>
              </Box>
            ) : (
              <VStack align="stretch" spacing={4}>
                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack justify="space-between" align="start" mb={4} wrap="wrap">
                    <Box minW={0}>
                      <Text fontWeight="semibold" noOfLines={1}>{report.title}</Text>
                      <Text color={subText} fontSize="xs" noOfLines={1}>
                        {selectedSong?.path ?? midiPath}
                      </Text>
                    </Box>
                    <Badge colorScheme={report.playability >= 75 ? "green" : "orange"} fontSize="sm">
                      {report.grade} · {report.playability}/100
                    </Badge>
                  </HStack>
                  <SimpleGrid columns={{ base: 2, md: 3, xl: 6 }} spacing={4}>
                    <StatValue label="原始音符" value={report.sourceNotes} />
                    <StatValue
                      label="保留音符"
                      value={`${report.audibleNotes}/${report.sourceNotes}`}
                      hint={
                        report.sourceNotes > 0
                          ? `${((report.audibleNotes / report.sourceNotes) * 100).toFixed(1)}%`
                          : undefined
                      }
                    />
                    <StatValue label="舍弃音符" value={report.dropped} />
                    <StatValue label="八度折叠" value={report.folded} />
                    <StatValue label="音符合并" value={report.merged} />
                    <StatValue
                      label="移调"
                      value={`${report.transpose > 0 ? "+" : ""}${report.transpose}`}
                      hint="半音"
                    />
                  </SimpleGrid>
                  <Divider my={4} />
                  <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4}>
                    <StatValue label="修饰键事件" value={report.modifierEvents} />
                    <StatValue label="互斥键切换" value={report.exclusiveSwaps} />
                    <StatValue label="有效速度上限" value={report.effectiveCeilingNps} hint="音符/秒" />
                    <StatValue label="曲目 P95 速度" value={report.p95Nps} hint="音符/秒" />
                  </SimpleGrid>
                  {!report.profileVerifiedInGame && (
                    <Alert status="warning" mt={4} borderRadius="md" alignItems="start">
                      <AlertIcon />
                      <Text fontSize="sm">
                        当前口琴指法与时序配置尚未完成游戏实测，评分和演奏时序仅供参考。
                      </Text>
                    </Alert>
                  )}
                </Box>

                <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={4} alignItems="start">
                  <Box
                    p={4}
                    border="1px solid"
                    borderColor={surfaceBorder}
                    borderRadius="md"
                    bg={surface}
                  >
                    <HStack justify="space-between" mb={3}>
                      <HStack spacing={2}>
                        <Music2 size={17} />
                        <Text fontWeight="semibold">简谱预览</Text>
                      </HStack>
                      <Badge variant="subtle">{report.audibleNotes} 音</Badge>
                    </HStack>
                    <Textarea
                      value={result?.notation ?? ""}
                      readOnly
                      minH={{ base: "320px", xl: "480px" }}
                      resize="vertical"
                      fontFamily="mono"
                      fontSize="sm"
                      lineHeight="1.8"
                      bg={inset}
                      aria-label="简谱预览"
                    />
                  </Box>

                  <VStack align="stretch" spacing={4}>
                    <Box
                      p={4}
                      border="1px solid"
                      borderColor={surfaceBorder}
                      borderRadius="md"
                      bg={surface}
                    >
                      <HStack justify="space-between" mb={3} wrap="wrap">
                        <Text fontWeight="semibold">转换明细</Text>
                        <Button
                          size="xs"
                          variant="outline"
                          leftIcon={busy === "simulate" ? <Spinner size="xs" /> : <Activity size={14} />}
                          onClick={() => void runSimulation()}
                          isDisabled={!midiPath || busy !== null}
                        >
                          生成指法时间轴
                        </Button>
                      </HStack>
                      {report.counters.filter((counter) => counter.value !== 0).length === 0 ? (
                        <Text color={subText} fontSize="sm">没有触发额外修正。</Text>
                      ) : (
                        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={2}>
                          {report.counters
                            .filter((counter) => counter.value !== 0)
                            .map((counter) => (
                              <HStack key={counter.id} justify="space-between" p={2} bg={inset} borderRadius="sm">
                                <Text fontSize="xs">{COUNTER_LABELS[counter.id] ?? counter.id}</Text>
                                <Badge variant="subtle">{counter.value}</Badge>
                              </HStack>
                            ))}
                        </SimpleGrid>
                      )}
                    </Box>

                    {simulation && (
                      <Box
                        p={4}
                        border="1px solid"
                        borderColor={surfaceBorder}
                        borderRadius="md"
                        bg={surface}
                      >
                        <Text fontWeight="semibold" mb={2}>指法时间轴</Text>
                        <Textarea
                          value={simulation}
                          readOnly
                          minH="240px"
                          resize="vertical"
                          fontFamily="mono"
                          fontSize="xs"
                          bg={inset}
                        />
                      </Box>
                    )}

                    <Box
                      p={4}
                      border="1px solid"
                      borderColor={surfaceBorder}
                      borderRadius="md"
                      bg={surface}
                    >
                      <HStack justify="space-between" mb={3} wrap="wrap">
                        <Text fontWeight="semibold">有效指法配置</Text>
                        <Button
                          size="xs"
                          variant="outline"
                          leftIcon={busy === "profile" ? <Spinner size="xs" /> : <SlidersHorizontal size={14} />}
                          onClick={() => void loadProfile()}
                          isDisabled={busy !== null}
                        >
                          查看当前配置
                        </Button>
                      </HStack>
                      {profileDump ? (
                        <Textarea
                          value={profileDump}
                          readOnly
                          minH="250px"
                          resize="vertical"
                          fontFamily="mono"
                          fontSize="xs"
                          bg={inset}
                        />
                      ) : (
                        <Text color={subText} fontSize="sm">
                          查看引擎实际加载的指法、按键与时序字段及其来源。
                        </Text>
                      )}
                    </Box>
                  </VStack>
                </SimpleGrid>
              </VStack>
            )}
          </TabPanel>

          <TabPanel px={0} pt={5}>
            <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={5} alignItems="start">
              <VStack align="stretch" spacing={4}>
                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack justify="space-between" align="start" mb={3} wrap="wrap">
                    <Box minW={0}>
                      <HStack spacing={2}>
                        <Headphones size={18} />
                        <Text fontWeight="semibold">离线试听</Text>
                      </HStack>
                      <Text color={subText} fontSize="sm" mt={1} noOfLines={1}>
                        {activeSong?.name ?? "先从曲库选择曲目"}
                      </Text>
                    </Box>
                    <HStack>
                      <IconButton
                        aria-label="上一首"
                        title="上一首"
                        icon={<SkipBack size={16} />}
                        size="sm"
                        variant="outline"
                        onClick={() => void moveQueue(-1)}
                        isDisabled={busy !== null || (queue.length === 0 && !midiPath)}
                      />
                      <IconButton
                        aria-label={isPlaying ? "暂停试听" : "播放试听"}
                        title={isPlaying ? "暂停试听" : "播放试听"}
                        icon={isPlaying ? <Pause size={16} /> : <Play size={16} />}
                        size="sm"
                        onClick={() => {
                          if (isPlaying) audioRef.current?.pause();
                          else void handlePlay();
                        }}
                        isDisabled={busy !== null || (!midiPath && !currentQueuePath)}
                      />
                      <IconButton
                        aria-label="下一首"
                        title="下一首"
                        icon={<SkipForward size={16} />}
                        size="sm"
                        variant="outline"
                        onClick={() => void moveQueue(1)}
                        isDisabled={busy !== null || (queue.length === 0 && !midiPath)}
                      />
                    </HStack>
                  </HStack>
                  {previewPath && previewFor === (currentQueuePath ?? midiPath) ? (
                    <audio
                      ref={audioRef}
                      controls
                      preload="metadata"
                      src={convertFileSrc(previewPath)}
                      onCanPlay={() => {
                        if (!playWhenReadyRef.current) return;
                        playWhenReadyRef.current = false;
                        void audioRef.current?.play().catch((reason: unknown) => setError(errorText(reason)));
                      }}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => void playNextOnEnd()}
                      style={{ width: "100%" }}
                    >
                      当前浏览器不支持音频播放。
                    </audio>
                  ) : (
                    <Button
                      leftIcon={busy === "preview" ? <Spinner size="sm" /> : <AudioLines size={16} />}
                      onClick={() => {
                        const target = currentQueuePath ?? midiPath;
                        if (target) void generatePreview(target, true);
                      }}
                      isDisabled={
                        busy !== null ||
                        (!currentQueuePath && !midiPath) ||
                        !auditionMatchesOptions
                      }
                    >
                      {busy === "preview" ? "正在生成音频" : "生成 WAV 并播放"}
                    </Button>
                  )}
                  {!auditionMatchesOptions && (
                    <Text color="orange.400" fontSize="xs" mt={2}>
                      试听与指法预演要求使用“保留最高音”复音策略。
                    </Text>
                  )}
                </Box>

                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack justify="space-between" mb={3}>
                    <HStack spacing={2}>
                      <ListMusic size={18} />
                      <Text fontWeight="semibold">队列控制</Text>
                    </HStack>
                    <Checkbox
                      size="sm"
                      isChecked={loopQueue}
                      onChange={(event) => setLoopQueue(event.target.checked)}
                    >
                      循环播放列表
                    </Checkbox>
                  </HStack>
                  <Text color={subText} fontSize="sm">
                    队列曲目仅在本机生成 WAV 试听，不模拟键鼠输入。
                  </Text>
                  {activeSong && (
                    <HStack mt={3}>
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Play size={14} />}
                        onClick={() => void handlePlay()}
                        isDisabled={busy !== null || !auditionMatchesOptions}
                      >
                        播放当前曲目
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setActiveTab(0)}>
                        管理曲库
                      </Button>
                    </HStack>
                  )}
                </Box>
              </VStack>

              <VStack align="stretch" spacing={4}>
                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <HStack spacing={2} mb={3}>
                    <FileDown size={18} />
                    <Text fontWeight="semibold">安全导出</Text>
                  </HStack>
                  <Text color={subText} fontSize="sm" mb={4}>
                    导出可查看、编辑的乐谱和时间轴数据。不会生成游戏宏或模拟按键脚本。
                  </Text>
                  <FormControl mb={4}>
                    <FormLabel fontSize="sm">导出格式</FormLabel>
                    <Select
                      value={exportTarget}
                      onChange={(event) => setExportTarget(event.target.value as ExportTarget)}
                    >
                      {EXPORT_TARGETS.map((target) => (
                        <option key={target.id} value={target.id}>{target.label}</option>
                      ))}
                    </Select>
                  </FormControl>
                  <Button
                    leftIcon={busy === "export" ? <Spinner size="sm" /> : <Download size={16} />}
                    onClick={() => void exportFile()}
                    isDisabled={!midiPath || busy !== null}
                  >
                    {busy === "export" ? "导出中" : "导出到文件"}
                  </Button>
                </Box>

                <Box
                  p={4}
                  border="1px solid"
                  borderColor={surfaceBorder}
                  borderRadius="md"
                  bg={surface}
                >
                  <Text fontWeight="semibold" mb={3}>当前任务</Text>
                  <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3}>
                    <StatValue label="曲目" value={selectedSong?.name ?? "未选择"} />
                    <StatValue label="速度" value={`${settings.speed.toFixed(2)} 倍`} />
                    <StatValue
                      label="时序"
                      value={settings.timingProfile === "df.reference" ? "标准时序" : "保守时序"}
                    />
                    <StatValue
                      label="复音"
                      value={
                        settings.reduction === "Highest"
                          ? "保留最高音"
                          : settings.reduction === "Lowest"
                            ? "保留最低音"
                            : settings.reduction === "Loudest"
                              ? "保留最响音"
                              : "音轨优先级"
                      }
                    />
                  </SimpleGrid>
                  {report && (
                    <Text color={subText} fontSize="xs" mt={3}>
                      最近分析：{report.grade} · {report.playability}/100 · {report.audibleNotes}/{report.sourceNotes} 音
                    </Text>
                  )}
                </Box>
              </VStack>
            </SimpleGrid>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </Box>
  );
}
