import {
  Box,
  Text,
  Heading,
  VStack,
  HStack,
  useColorModeValue,
  Badge,
  Spinner,
  SimpleGrid,
  Input,
  InputGroup,
  InputLeftElement,
  Button,
  Wrap,
  WrapItem,
  Divider,
} from "@chakra-ui/react";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { useState, useEffect, useRef, useCallback, useMemo, memo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import {
  Search,
  Copy,
  Check,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Globe,
  Map,
  Music2,
  Image,
  Dices,
  BarChart3,
} from "lucide-react";
import { Link } from "react-router-dom";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { CustomSelect } from "@/components/special/custom-select";
import { useBackground } from "@/contexts/background-context";
import { useThemeColor } from "@/contexts/theme-color-context";
import { useAdaptiveTextColor } from "@/hooks/use-adaptive-text-color";
import GunLoadoutBrowser from "@/components/df/GunLoadoutBrowser";

// ── Types ──
interface DeltaPasswordItem {
  name: string;
  password: string;
}

interface Category {
  id: number;
  name: string;
  icon: string;
  sort_order: number;
  loadout_count: number;
}

interface WeaponItem {
  weapon_name: string;
  count: number;
}

interface LoadoutItem {
  id: number;
  category_id: number;
  weapon_name: string;
  code: string;
  description: string;
  cost: number;
  author: string;
  likes: number;
  status: string;
  created_at: string;
  category_name: string;
}

interface LoadoutsResponse {
  data: LoadoutItem[];
  total: number;
  page: number;
  totalPages: number;
}

// ── API ──
const API_BASE = "https://df.nexbox.top";

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text.slice(0, 100) || `HTTP ${res.status}`);
  }
  return res.json();
}

// ── PasswordCard (unchanged) ──
function PasswordCard() {
  const { t } = useTranslation();
  const toast = useDynamicIsland("target");
  const [passwords, setPasswords] = useState<DeltaPasswordItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const textColor = useColorModeValue("#000000", "#ffffff");
  const plainCardBg = useColorModeValue("white", "#111111");
  const plainCardBorder = useColorModeValue("gray.200", "#333333");
  const cardItemBg = useColorModeValue("gray.50", "#1a1a1a");
  const cardItemHoverBg = useColorModeValue("gray.100", "#222222");
  const { liquidGlassEnabled } = useBackground();

  useEffect(() => {
    loadPasswords();
    const interval = setInterval(loadPasswords, 60000);
    return () => clearInterval(interval);
  }, []);

  const loadPasswords = async () => {
    try {
      const data = await invoke<DeltaPasswordItem[]>("get_delta_passwords");
      setPasswords(data);
    } catch (error) {
      console.error("Failed to load passwords:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = async (text: string, index: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      toast({
        title: t("deltaForce.copySuccess"),
        status: "success",
        duration: 2000,
        isClosable: true,
      });
      setTimeout(() => setCopiedIndex(null), 2000);
    } catch {
      toast({
        title: t("deltaForce.copyFailed"),
        status: "error",
        duration: 2000,
        isClosable: true,
      });
    }
  };

  const content = (
    <VStack align="stretch" spacing={4}>
      <Text fontWeight="semibold" fontSize="md" color={textColor}>
        {t("deltaForce.dailyPassword")}
      </Text>
      {isLoading ? (
        <HStack justify="center" py={4}>
          <Spinner size="sm" color={primaryColor} />
          <Text color={subTextColor} fontSize="sm">
            {t("deltaForce.loading")}
          </Text>
        </HStack>
      ) : passwords.length === 0 ? (
        <Text color={subTextColor} fontSize="sm">
          {t("deltaForce.noPassword")}
        </Text>
      ) : (
        <HStack spacing={3} align="stretch" wrap="wrap">
          {passwords.map((item, index) => {
            const passwordCard = (
              <VStack spacing={2} align="center">
                <MapPin size={18} color={primaryColor} />
                <Text color={subTextColor} fontSize="sm" fontWeight="medium">
                  {item.name}
                </Text>
                <Text color={primaryColor} fontWeight="bold" fontSize="xl" letterSpacing="wider">
                  {item.password}
                </Text>
                {copiedIndex === index && (
                  <Badge colorScheme="green" fontSize="xs">
                    <Check size={10} style={{ display: "inline" }} /> {t("deltaForce.copied")}
                  </Badge>
                )}
              </VStack>
            );

            if (liquidGlassEnabled) {
              return (
                <Box
                  key={index}
                  flex="1"
                  minW="140px"
                  cursor="pointer"
                  onClick={() => copyToClipboard(item.password, index)}
                >
                  <LiquidGlassCard p={4}>{passwordCard}</LiquidGlassCard>
                </Box>
              );
            }

            return (
              <Box
                key={index}
                flex="1"
                minW="140px"
                p={4}
                borderRadius="xl"
                bg={cardItemBg}
                cursor="pointer"
                onClick={() => copyToClipboard(item.password, index)}
                _hover={{ bg: cardItemHoverBg }}
                transition="background-color 0.2s"
              >
                {passwordCard}
              </Box>
            );
          })}
        </HStack>
      )}
    </VStack>
  );

  if (liquidGlassEnabled) {
    return <LiquidGlassCard p={5}>{content}</LiquidGlassCard>;
  }
  return (
    <Box
      bg={plainCardBg}
      borderRadius="xl"
      p={5}
      border="1px solid"
      borderColor={plainCardBorder}
    >
      {content}
    </Box>
  );
}

// ── MoreGunCodesCard ──
function MoreGunCodesCard() {
  const { t } = useTranslation();
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const { liquidGlassEnabled } = useBackground();
  const textColor = useColorModeValue("#000000", "#ffffff");

  const content = (
    <VStack align="center" spacing={3} py={2} justify="center" h="100%">
      <Globe size={28} color={primaryColor} />
      <Text fontWeight="semibold" fontSize="sm" color={textColor} textAlign="center">
        {t("deltaForce.moreGunCodes", "更多改枪码")}
      </Text>
      <Text color={subTextColor} fontSize="xs" textAlign="center">
        {t("deltaForce.moreGunCodesDesc", "探索更多改枪码平台")}
      </Text>
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <Box flex={1} as={Link} to="/delta-force/other-platforms" style={{ textDecoration: "none" }}>
        <LiquidGlassCard p={4} h="100%" cursor="pointer">
          {content}
        </LiquidGlassCard>
      </Box>
    );
  }

  return (
    <Box
      flex={1}
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      cursor="pointer"
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.2s"
      as={Link}
      to="/delta-force/other-platforms"
      style={{ textDecoration: "none" }}
    >
      {content}
    </Box>
  );
}

function HarmonicaCard() {
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const { liquidGlassEnabled } = useBackground();
  const textColor = useColorModeValue("#000000", "#ffffff");

  const content = (
    <VStack align="center" spacing={3} py={2} justify="center" h="100%">
      <Music2 size={28} color={primaryColor} />
      <Text fontWeight="semibold" fontSize="sm" color={textColor} textAlign="center">
        游戏口琴
      </Text>
      <Text color={subTextColor} fontSize="xs" textAlign="center">
        MIDI 简谱与试听
      </Text>
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <Box flex={1} as={Link} to="/delta-force/harmonica" style={{ textDecoration: "none" }}>
        <LiquidGlassCard p={4} h="100%" cursor="pointer">
          {content}
        </LiquidGlassCard>
      </Box>
    );
  }

  return (
    <Box
      flex={1}
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      cursor="pointer"
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.2s"
      as={Link}
      to="/delta-force/harmonica"
      style={{ textDecoration: "none" }}
    >
      {content}
    </Box>
  );
}

// ── RouletteCard ──
function RouletteCard() {
  const { t } = useTranslation();
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const { liquidGlassEnabled } = useBackground();
  const textColor = useColorModeValue("#000000", "#ffffff");

  const content = (
    <VStack align="center" spacing={3} py={2} justify="center" h="100%">
      <Dices size={28} color={primaryColor} />
      <Text fontWeight="semibold" fontSize="sm" color={textColor} textAlign="center">
        {t("deltaForce.roulette.title", "随机装备")}
      </Text>
      <Text color={subTextColor} fontSize="xs" textAlign="center">
        {t("deltaForce.roulette.desc", "为下次任务随机生成完整装备配置")}
      </Text>
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <Box flex={1} as={Link} to="/delta-force/random-equipment" style={{ textDecoration: "none" }}>
        <LiquidGlassCard p={4} h="100%" cursor="pointer">
          {content}
        </LiquidGlassCard>
      </Box>
    );
  }

  return (
    <Box
      flex={1}
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      cursor="pointer"
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.2s"
      as={Link}
      to="/delta-force/random-equipment"
      style={{ textDecoration: "none" }}
    >
      {content}
    </Box>
  );
}

// ── OfficialMapCard ──
function OfficialMapCard() {
  const { t } = useTranslation();
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const { liquidGlassEnabled } = useBackground();
  const textColor = useColorModeValue("#000000", "#ffffff");
  const [isOpening, setIsOpening] = useState(false);
  const toast = useDynamicIsland("target");

  const handleOpen = async () => {
    if (isOpening) return;
    setIsOpening(true);
    try {
      await invoke("open_platform_window", {
        url: "https://df.qq.com/cp/a20240729directory/",
        title: t("deltaForce.officialMapToolTitle", "三角洲行动 - 官方地图工具"),
        label: `official-map-${Date.now()}`,
      });
    } catch {
      toast({
        title: t("deltaForce.openFailed", "打开失败"),
        status: "error",
        duration: 2000,
        isClosable: true,
      });
    } finally {
      setIsOpening(false);
    }
  };

  const content = (
    <VStack align="center" spacing={3} py={2} justify="center" h="100%">
      <Map size={28} color={primaryColor} />
      <Text fontWeight="semibold" fontSize="sm" color={textColor} textAlign="center">
        {t("deltaForce.officialMaps", "官方地图")}
      </Text>
      <Text color={subTextColor} fontSize="xs" textAlign="center">
        {t("deltaForce.mapToolDesc", "物资点、出生点、撤离点及首领坐标")}
      </Text>
      {isOpening && <Spinner size="xs" color={primaryColor} />}
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <Box flex={1}>
        <LiquidGlassCard p={4} h="100%" cursor="pointer" onClick={handleOpen}>
          {content}
        </LiquidGlassCard>
      </Box>
    );
  }

  return (
    <Box
      flex={1}
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      cursor="pointer"
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.2s"
      onClick={handleOpen}
    >
      {content}
    </Box>
  );
}

// ── OfficialWallpaperCard ──
function OfficialWallpaperCard() {
  const { t } = useTranslation();
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const { liquidGlassEnabled } = useBackground();
  const textColor = useColorModeValue("#000000", "#ffffff");
  const [isOpening, setIsOpening] = useState(false);
  const toast = useDynamicIsland("target");

  const handleOpen = async () => {
    if (isOpening) return;
    setIsOpening(true);
    try {
      const { open } = await import("@tauri-apps/plugin-shell");
      await open("https://df.qq.com/cp/community1031/wallpaper.html#/");
    } catch {
      toast({
        title: t("deltaForce.openFailed", "打开失败"),
        status: "error",
        duration: 2000,
        isClosable: true,
      });
    } finally {
      setIsOpening(false);
    }
  };

  const content = (
    <VStack align="center" spacing={3} py={2} justify="center" h="100%">
      <Image size={28} color={primaryColor} />
      <Text fontWeight="semibold" fontSize="sm" color={textColor} textAlign="center">
        {t("deltaForce.officialWallpaper", "官方壁纸")}
      </Text>
      <Text color={subTextColor} fontSize="xs" textAlign="center">
        {t("deltaForce.wallpaperDesc", "官方高清壁纸下载")}
      </Text>
      {isOpening && <Spinner size="xs" color={primaryColor} />}
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <Box flex={1}>
        <LiquidGlassCard p={4} h="100%" cursor="pointer" onClick={handleOpen}>
          {content}
        </LiquidGlassCard>
      </Box>
    );
  }

  return (
    <Box
      flex={1}
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      cursor="pointer"
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.2s"
      onClick={handleOpen}
    >
      {content}
    </Box>
  );
}

// ── Memoized LoadoutCard ──
const LoadoutCard = memo(function LoadoutCard({
  item,
  isCopied,
  onCopy,
  textColor,
  subTextColor,
  borderColor,
  cardBg,
  cardHoverBg,
  liquidGlassEnabled,
  primaryColor,
}: {
  item: LoadoutItem;
  isCopied: boolean;
  onCopy: (id: number, code: string) => void;
  textColor: string;
  subTextColor: string;
  borderColor: string;
  cardBg: string;
  cardHoverBg: string;
  liquidGlassEnabled: boolean;
  primaryColor: string;
}) {
  const codeBackground = useColorModeValue("gray.100", "#2a2a2a");
  const code = (
    <VStack align="stretch" spacing={3}>
      <HStack justify="space-between" align="flex-start">
        <HStack spacing={2} minW={0} flex={1}>
          <Text fontWeight="bold" fontSize="md" color={textColor} noOfLines={1}>
            {item.weapon_name}
          </Text>
          <Badge
            variant="subtle"
            bg={`${primaryColor}20`}
            color={primaryColor}
            fontSize="xs"
            flexShrink={0}
          >
            {item.category_name}
          </Badge>
        </HStack>
        <Text fontSize="sm" color={subTextColor} flexShrink={0} whiteSpace="nowrap">
          💰 {Number(item.cost).toLocaleString()}
        </Text>
      </HStack>

      <Box position="relative">
        <Text
          fontSize="sm"
          fontFamily="monospace"
          bg={codeBackground}
          p={3}
          borderRadius="lg"
          wordBreak="break-all"
          lineHeight="1.6"
          color={textColor}
          pr="70px"
        >
          {item.code}
        </Text>
        <Button
          size="xs"
          position="absolute"
          right={2}
          top={2}
          variant={isCopied ? "solid" : "outline"}
          bg={isCopied ? "#48BB78" : "transparent"}
          color={isCopied ? "white" : primaryColor}
          borderColor={isCopied ? undefined : primaryColor}
          _hover={isCopied ? {} : { bg: `${primaryColor}15` }}
          onClick={() => onCopy(item.id, item.code)}
          leftIcon={isCopied ? <Check size={12} /> : <Copy size={12} />}
        >
          {isCopied ? "已复制" : "复制"}
        </Button>
      </Box>

      {item.description && (
        <Text fontSize="sm" color={subTextColor}>
          {item.description}
        </Text>
      )}

      <HStack justify="space-between" pt={1} borderTop="1px solid" borderColor={borderColor}>
        <Text fontSize="sm" color={subTextColor}>
          {item.author || "匿名"}
        </Text>
      </HStack>
    </VStack>
  );

  if (liquidGlassEnabled) {
    return <LiquidGlassCard p={4}>{code}</LiquidGlassCard>;
  }
  return (
    <Box
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.15s"
    >
      {code}
    </Box>
  );
});

// ── GunLoadoutBrowser ──
export const LuanzhiGunLoadoutBrowser = memo(function LuanzhiGunLoadoutBrowser() {
  const { t } = useTranslation();
  const toast = useDynamicIsland("target");
  const { getActiveColor } = useThemeColor();
  const { liquidGlassEnabled } = useBackground();

  const primaryColor = getActiveColor();
  const textColor = useColorModeValue("#000000", "#ffffff");
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");

  const [categories, setCategories] = useState<Category[]>([]);
  const [weaponsMap, setWeaponsMap] = useState<Record<number, WeaponItem[]>>({});
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | "all">("all");
  const [selectedWeapon, setSelectedWeapon] = useState("");
  const [loadouts, setLoadouts] = useState<LoadoutItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const weaponsLoadedRef = useRef(new Set<number>());

  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  // ── Load categories ──
  useEffect(() => {
    (async () => {
      try {
        const cats = await apiGet<Category[]>("/api/categories");
        setCategories(cats);
      } catch (err) {
        console.error("Failed to load categories:", err);
      }
    })();
  }, []);

  const loadLoadouts = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const params = new URLSearchParams();
      if (selectedCategoryId !== "all") params.set("category_id", String(selectedCategoryId));
      if (selectedWeapon) params.set("weapon_name", selectedWeapon);
      if (activeSearch.trim()) params.set("search", activeSearch.trim());
      params.set("page", String(page));

      const res = await fetch(`${API_BASE}/api/loadouts?${params}`, { signal: controller.signal });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text.slice(0, 100) || `HTTP ${res.status}`);
      }
      const result: LoadoutsResponse = await res.json();
      if (controller.signal.aborted) return;
      setLoadouts(result.data);
      setTotal(result.total);
      setTotalPages(result.totalPages);
      setIsInitialLoading(false);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      toast({
        title: "加载失败",
        description: String(err),
        status: "error",
        duration: 3000,
        isClosable: true,
      });
      setLoadouts([]);
      setIsInitialLoading(false);
    }
  }, [selectedCategoryId, selectedWeapon, page, activeSearch, toast]);

  // ── Load loadouts on filter change ──
  useEffect(() => {
    void loadLoadouts();
    return () => abortRef.current?.abort();
  }, [loadLoadouts]);

  // ── Load weapons when category selected ──
  useEffect(() => {
    if (selectedCategoryId === "all") {
      setSelectedWeapon("");
      return;
    }
    const categoryId = selectedCategoryId;
    if (!weaponsLoadedRef.current.has(categoryId)) {
      weaponsLoadedRef.current.add(categoryId);
      (async () => {
        try {
          const weapons = await apiGet<WeaponItem[]>(`/api/weapons/${categoryId}`);
          setWeaponsMap((prev) => ({ ...prev, [categoryId]: weapons }));
        } catch (err) {
          weaponsLoadedRef.current.delete(categoryId);
          console.error("Failed to load weapons:", err);
        }
      })();
    }
    setSelectedWeapon("");
  }, [selectedCategoryId]);

  // ── Search debounce ──
  const handleSearchChange: React.ChangeEventHandler<HTMLInputElement> = useCallback((e) => {
    const val = e.target.value;
    setSearchQuery(val);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setActiveSearch(val);
      setPage(1);
    }, 300);
  }, []);

  // ── Copy code ──
  const handleCopy = useCallback(async (id: number, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // silent
    }
  }, []);

  // ── Memoized category pills ──
  const categoryPills = useMemo(
    () => (
      <Wrap spacing={2} mb={1}>
        <WrapItem>
          <Box
            as="button"
            px={4}
            py={2}
            borderRadius="full"
            fontSize="sm"
            fontWeight="medium"
            bg={selectedCategoryId === "all" ? primaryColor : "transparent"}
            color={selectedCategoryId === "all" ? "white" : subTextColor}
            border="1px solid"
            borderColor={selectedCategoryId === "all" ? primaryColor : borderColor}
            _hover={{ bg: selectedCategoryId === "all" ? primaryColor : cardHoverBg }}
            transition="all 0.15s"
            onClick={() => {
              setSelectedCategoryId("all");
              setPage(1);
            }}
          >
            {t("deltaForce.allCategories")}
          </Box>
        </WrapItem>
        {categories.map((cat) => (
          <WrapItem key={cat.id}>
            <Box
              as="button"
              px={4}
              py={2}
              borderRadius="full"
              fontSize="sm"
              fontWeight="medium"
              bg={
                selectedCategoryId === cat.id && selectedWeapon === ""
                  ? primaryColor
                  : "transparent"
              }
              color={
                selectedCategoryId === cat.id && selectedWeapon === "" ? "white" : subTextColor
              }
              border="1px solid"
              borderColor={
                selectedCategoryId === cat.id && selectedWeapon === "" ? primaryColor : borderColor
              }
              _hover={{
                bg:
                  selectedCategoryId === cat.id && selectedWeapon === ""
                    ? primaryColor
                    : cardHoverBg,
              }}
              transition="all 0.15s"
              onClick={() => {
                setSelectedCategoryId(cat.id);
                setPage(1);
              }}
            >
              {cat.name}
              <Text as="span" ml={1} fontSize="xs" opacity={0.7}>
                {cat.loadout_count}
              </Text>
            </Box>
          </WrapItem>
        ))}
      </Wrap>
    ),
    [
      categories,
      selectedCategoryId,
      selectedWeapon,
      primaryColor,
      subTextColor,
      borderColor,
      cardHoverBg,
      t,
    ],
  );

  const showEmpty = !isInitialLoading && loadouts.length === 0;
  const showCards = loadouts.length > 0;

  const weaponCodesContent = (
    <>
      <HStack justify="space-between" align="center" mb={1}>
        <HStack spacing={3}>
          <Heading size="md" color={textColor}>
            {t("deltaForce.weaponCodes")}
          </Heading>
          <Text fontSize="sm" color={subTextColor}>
            {total} 条
          </Text>
        </HStack>
      </HStack>

      {categoryPills}

      <HStack spacing={3} wrap="wrap">
        <InputGroup maxW="280px" size="sm">
          <InputLeftElement>
            <Search size={14} />
          </InputLeftElement>
          <Input
            placeholder={t("deltaForce.searchPlaceholder")}
            value={searchQuery}
            onChange={handleSearchChange}
            borderRadius="full"
          />
        </InputGroup>

        {selectedCategoryId !== "all" && weaponsMap[selectedCategoryId]?.length > 0 && (
          <CustomSelect
            value={selectedWeapon}
            onChange={(val) => {
              setSelectedWeapon(val);
              setPage(1);
            }}
            options={[
              { value: "", label: t("deltaForce.allWeapons") },
              ...weaponsMap[selectedCategoryId].map((w) => ({
                value: w.weapon_name,
                label: `${w.weapon_name} (${w.count})`,
              })),
            ]}
            width="180px"
            placeholder={t("deltaForce.allWeapons")}
          />
        )}
      </HStack>

      <Divider my={2} />

      {isInitialLoading ? (
        <HStack justify="center" py={10}>
          <Spinner size="md" color={primaryColor} />
        </HStack>
      ) : showEmpty ? (
        <VStack py={10} spacing={2}>
          <Text color={subTextColor} fontSize="sm">
            {t("deltaForce.noLoadouts")}
          </Text>
          <Text color={subTextColor} fontSize="xs">
            {t("deltaForce.noLoadoutsHint")}
          </Text>
        </VStack>
      ) : null}

      {showCards && (
        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
          {loadouts.map((item) => (
            <LoadoutCard
              key={item.id}
              item={item}
              isCopied={copiedId === item.id}
              onCopy={handleCopy}
              textColor={textColor}
              subTextColor={subTextColor}
              borderColor={borderColor}
              cardBg={cardBg}
              cardHoverBg={cardHoverBg}
              liquidGlassEnabled={liquidGlassEnabled}
              primaryColor={primaryColor}
            />
          ))}
        </SimpleGrid>
      )}

      {showCards && totalPages > 1 && (
        <HStack justify="center" spacing={4} pt={4}>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<ChevronLeft size={14} />}
            isDisabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {t("deltaForce.previousPage")}
          </Button>
          <Text fontSize="sm" color={subTextColor}>
            {t("deltaForce.pageInfo", { page, totalPages })}
          </Text>
          <Button
            size="sm"
            variant="outline"
            rightIcon={<ChevronRight size={14} />}
            isDisabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {t("deltaForce.nextPage")}
          </Button>
        </HStack>
      )}

    </>
  );

  const plainCardBg = useColorModeValue("white", "#111111");
  const plainCardBorder = useColorModeValue("gray.200", "#333333");
  const codesWrapper = liquidGlassEnabled ? (
    <LiquidGlassCard p={5}>{weaponCodesContent}</LiquidGlassCard>
  ) : (
    <Box
      bg={plainCardBg}
      borderRadius="xl"
      p={5}
      border="1px solid"
      borderColor={plainCardBorder}
    >
      {weaponCodesContent}
    </Box>
  );

  return codesWrapper;
});

// ── StatsAnalysisCard ──
function StatsAnalysisCard() {
  const { t } = useTranslation();
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const subTextColor = useColorModeValue("#000000", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const cardHoverBg = useColorModeValue("gray.100", "#222222");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const { liquidGlassEnabled } = useBackground();
  const textColor = useColorModeValue("#000000", "#ffffff");

  const content = (
    <VStack align="center" spacing={3} py={2} justify="center" h="100%">
      <BarChart3 size={28} color={primaryColor} />
      <Text fontWeight="semibold" fontSize="sm" color={textColor} textAlign="center">
        {t("deltaForce.stats", "战绩分析")}
      </Text>
      <Text color={subTextColor} fontSize="xs" textAlign="center">
        {t("deltaForce.statsDesc", "战绩 / 藏品 / 出货多维数据分析")}
      </Text>
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <Box flex={1} as={Link} to="/delta-force/stats" style={{ textDecoration: "none" }}>
        <LiquidGlassCard p={4} h="100%" cursor="pointer">
          {content}
        </LiquidGlassCard>
      </Box>
    );
  }

  return (
    <Box
      flex={1}
      bg={cardBg}
      borderRadius="3xl"
      p={4}
      border="1px solid"
      borderColor={borderColor}
      cursor="pointer"
      _hover={{ bg: cardHoverBg }}
      transition="background-color 0.2s"
      as={Link}
      to="/delta-force/stats"
      style={{ textDecoration: "none" }}
    >
      {content}
    </Box>
  );
}

// ── Main Page ──
export default function DeltaForcePage() {
  const { t } = useTranslation();
  const adaptiveTitle = useAdaptiveTextColor();

  return (
    <Box pt={8} pb={8}>
      <Heading size="lg" color={adaptiveTitle.text} textShadow={adaptiveTitle.shadow} mb={6}>
        {t("deltaForce.title")}
      </Heading>

      {/* 每日密码 - 全宽 */}
      <Box mb={6}>
        <PasswordCard />
      </Box>

      {/* 随机装备 / 战绩分析 / 更多改枪码 / 口琴 / 官方地图 / 官方壁纸 */}
      <HStack align="stretch" spacing={6} mb={6} wrap="wrap">
        <RouletteCard />
        <StatsAnalysisCard />
        <MoreGunCodesCard />
        <HarmonicaCard />
        <OfficialMapCard />
        <OfficialWallpaperCard />
      </HStack>

      {/* 改枪码浏览器 */}
      <GunLoadoutBrowser />
    </Box>
  );
}
