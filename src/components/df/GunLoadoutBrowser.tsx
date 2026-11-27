import {
  Badge,
  Box,
  Button,
  Heading,
  HStack,
  IconButton,
  Input,
  InputGroup,
  InputLeftElement,
  Select,
  SimpleGrid,
  Spinner,
  Tab,
  TabList,
  Tabs,
  Text,
  Tooltip,
  useColorModeValue,
  VStack,
  Wrap,
  WrapItem,
} from "@chakra-ui/react";
import { Check, ChevronLeft, ChevronRight, Copy, RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { useLiquidGlassSurface } from "@/components/special/use-liquid-glass-surface";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  fetchLuanzhiLoadouts,
  type LuanzhiLoadoutsResponse,
} from "@/lib/luanzhi-loadouts";

const PAGE_SIZE = 36;

type SortKey =
  | "default"
  | "weapon-asc"
  | "weapon-desc"
  | "title-asc"
  | "title-desc"
  | "season-desc"
  | "season-asc"
  | "price-asc"
  | "price-desc";

function compareText(left: string, right: string): number {
  return left.localeCompare(right, "zh-CN", { numeric: true, sensitivity: "base" });
}

function parsePriceLabel(label: string): number | null {
  const tenThousands = label.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:万|[wW])/);
  if (tenThousands) return Number(tenThousands[1]) * 10_000;

  const fee = label.match(/(\d+(?:\.\d+)?)\s*费/);
  return fee ? Number(fee[1]) : null;
}

export default function GunLoadoutBrowser() {
  const toast = useDynamicIsland("target");
  const surface = useLiquidGlassSurface();
  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const textColor = useColorModeValue("gray.900", "white");
  const secondaryColor = useColorModeValue("gray.600", "gray.300");
  const codeBackground = useColorModeValue("rgba(255,255,255,0.75)", "rgba(0,0,0,0.35)");
  const [catalog, setCatalog] = useState<LuanzhiLoadoutsResponse | null>(null);
  const [recommended, setRecommended] = useState(false);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("");
  const [weapon, setWeapon] = useState("");
  const [season, setSeason] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("default");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [copiedCode, setCopiedCode] = useState("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setCatalog(null);
    fetchLuanzhiLoadouts(recommended, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [recommended, refreshKey]);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  const items = useMemo(() => catalog?.items ?? [], [catalog]);
  const modes = useMemo(() => [...new Set(items.map((item) => item.mode).filter(Boolean))], [items]);
  const weapons = useMemo(
    () => [...new Set(items.filter((item) => !mode || item.mode === mode).map((item) => item.weapon))]
      .filter(Boolean).sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true })),
    [items, mode],
  );
  const seasons = useMemo(
    () => [...new Set(items.map((item) => item.season).filter(Boolean))].sort(),
    [items],
  );
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter((item) =>
      (!mode || item.mode === mode)
      && (!weapon || item.weapon === weapon)
      && (!season || item.season === season)
      && (!query || [item.weapon, item.title, item.description, item.code]
        .some((value) => value.toLocaleLowerCase().includes(query))),
    );
  }, [items, mode, weapon, season, search]);
  const sortedItems = useMemo(() => {
    if (sortKey === "default") return filtered;

    const descending = sortKey.endsWith("desc");
    if (sortKey.startsWith("price")) {
      return [...filtered].sort((a, b) => {
        const left = parsePriceLabel(a.priceLabel);
        const right = parsePriceLabel(b.priceLabel);
        if (left === null) return right === null ? 0 : 1;
        if (right === null) return -1;
        const order = left - right;
        return descending ? -order : order;
      });
    }

    const field: "weapon" | "title" | "season" = sortKey.startsWith("weapon")
      ? "weapon"
      : sortKey.startsWith("title")
        ? "title"
        : "season";
    return [...filtered].sort((a, b) => {
      const order = compareText(a[field], b[field]);
      return descending ? -order : order;
    });
  }, [filtered, sortKey]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleItems = sortedItems.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const fetchedAt = catalog?.fetchedAt ? new Date(catalog.fetchedAt) : null;
  const snapshotDate = fetchedAt && !Number.isNaN(fetchedAt.getTime())
    ? fetchedAt.toLocaleDateString("zh-CN")
    : null;

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedCode(""), 2000);
    } catch {
      toast({ title: "复制失败，请重试", status: "error", duration: 2000 });
    }
  };

  return (
    <VStack as="section" align="stretch" spacing={4} color={textColor} aria-label="乱枝改枪码">
      <Box
        p={4}
        borderRadius="lg"
        bg={surface.background}
        border="1px solid"
        borderColor={surface.border}
        backdropFilter={surface.backdropFilter}
      >
        <HStack justify="space-between" align="start" spacing={3}>
          <Box>
            <HStack wrap="wrap">
              <Heading size="md">乱枝改枪码</Heading>
              {catalog && <Text fontSize="sm" color={secondaryColor}>{filtered.length} 条</Text>}
            </HStack>
            {snapshotDate && (
              <Text mt={1} fontSize="xs" color={secondaryColor}>数据快照：{snapshotDate}</Text>
            )}
          </Box>
          <Tooltip label="刷新改枪码">
            <IconButton
              aria-label="刷新改枪码"
              icon={<RefreshCw size={16} />}
              size="sm"
              variant="ghost"
              isDisabled={loading}
              onClick={() => setRefreshKey((value) => value + 1)}
            />
          </Tooltip>
        </HStack>

        <Tabs
          index={recommended ? 1 : 0}
          onChange={(index) => {
            setRecommended(index === 1);
            setMode("");
            setWeapon("");
            setSeason("");
            setPage(1);
          }}
          size="sm"
          mt={3}
        >
          <TabList>
            <Tab _selected={{ color: primaryColor, borderColor: primaryColor }}>全部改枪码</Tab>
            <Tab _selected={{ color: primaryColor, borderColor: primaryColor }}>推荐改枪码</Tab>
          </TabList>
        </Tabs>

        <HStack spacing={3} mt={4} wrap="wrap" align="stretch">
          <InputGroup size="sm" flex="1" minW="180px">
            <InputLeftElement><Search size={14} /></InputLeftElement>
            <Input
              aria-label="搜索改枪码"
              placeholder="搜索枪械、方案或改枪码"
              value={search}
              onChange={(event) => { setSearch(event.target.value); setPage(1); }}
              borderRadius="md"
            />
          </InputGroup>
          <Select
            size="sm"
            aria-label="枪械"
            width={{ base: "100%", sm: "180px" }}
            value={weapon}
            onChange={(event) => { setWeapon(event.target.value); setPage(1); }}
          >
            <option value="">全部枪械</option>
            {weapons.map((name) => <option key={name} value={name}>{name}</option>)}
          </Select>
          <Select
            size="sm"
            aria-label="排序方式"
            width={{ base: "100%", sm: "170px" }}
            value={sortKey}
            onChange={(event) => { setSortKey(event.target.value as SortKey); setPage(1); }}
          >
            <option value="default">默认顺序</option>
            <option value="weapon-asc">枪械名称升序</option>
            <option value="weapon-desc">枪械名称降序</option>
            <option value="title-asc">方案名称升序</option>
            <option value="title-desc">方案名称降序</option>
            <option value="season-desc">赛季从新到旧</option>
            <option value="season-asc">赛季从旧到新</option>
            <option value="price-asc">价格从低到高</option>
            <option value="price-desc">价格从高到低</option>
          </Select>
          {seasons.length > 0 && (
            <Select
              size="sm"
              aria-label="赛季"
              width={{ base: "100%", sm: "140px" }}
              value={season}
              onChange={(event) => { setSeason(event.target.value); setPage(1); }}
            >
              <option value="">全部赛季</option>
              {seasons.map((name) => <option key={name} value={name}>{name}</option>)}
            </Select>
          )}
        </HStack>

        {modes.length > 0 && (
          <Wrap mt={3} spacing={2}>
            {["", ...modes].map((name) => (
              <WrapItem key={name}>
                <Button
                  size="xs"
                  variant={mode === name ? "solid" : "ghost"}
                  bg={mode === name ? primaryColor : undefined}
                  color={mode === name ? "white" : textColor}
                  aria-pressed={mode === name}
                  onClick={() => { setMode(name); setWeapon(""); setPage(1); }}
                >
                  {name || "全部模式"}
                </Button>
              </WrapItem>
            ))}
          </Wrap>
        )}
        {catalog?.syncWarning && <Text role="status" mt={3} fontSize="sm">{catalog.syncWarning}</Text>}
      </Box>

      {loading ? (
        <HStack justify="center" py={10} aria-label="正在加载改枪码">
          <Spinner color={primaryColor} />
        </HStack>
      ) : error ? (
        <LiquidGlassCard p={5} borderRadius="lg">
          <VStack align="start" spacing={3} role="alert">
            <Text fontWeight="medium">暂时无法连接乱枝改枪码</Text>
            <Text fontSize="sm" color={secondaryColor}>{error}</Text>
            <Button size="sm" leftIcon={<RefreshCw size={14} />} onClick={() => setRefreshKey((value) => value + 1)}>
              重试
            </Button>
          </VStack>
        </LiquidGlassCard>
      ) : !visibleItems.length ? (
        <LiquidGlassCard p={5} borderRadius="lg">
          <Text>{recommended && !items.length ? "暂无已核验的推荐方案" : "没有匹配的改枪码"}</Text>
        </LiquidGlassCard>
      ) : (
        <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
          {visibleItems.map((item) => (
            <LiquidGlassCard key={item.id} p={4} borderRadius="lg">
              <VStack align="stretch" spacing={3}>
                <HStack justify="space-between" align="start" wrap="wrap">
                  <HStack wrap="wrap">
                    <Text fontWeight="bold">{item.weapon}</Text>
                    <Badge>{item.mode}</Badge>
                    {item.season && <Badge>{item.season}</Badge>}
                  </HStack>
                  <Text fontSize="sm" color={secondaryColor}>{item.priceLabel || "价格未知"}</Text>
                </HStack>
                {item.title && <Text fontSize="sm">{item.title}</Text>}
                <HStack p={3} borderRadius="md" bg={codeBackground} align="start">
                  <Text fontFamily="monospace" fontSize="sm" flex="1" minW={0} wordBreak="break-all">
                    {item.code}
                  </Text>
                  <Tooltip label={copiedCode === item.code ? "已复制" : "复制改枪码"}>
                    <IconButton
                      size="xs"
                      flexShrink={0}
                      variant="ghost"
                      color={copiedCode === item.code ? "green.500" : primaryColor}
                      aria-label={copiedCode === item.code ? "已复制" : `复制 ${item.weapon} 改枪码`}
                      icon={copiedCode === item.code ? <Check size={15} /> : <Copy size={15} />}
                      onClick={() => copyCode(item.code)}
                    />
                  </Tooltip>
                </HStack>
                {item.description && <Text fontSize="sm" color={secondaryColor}>{item.description}</Text>}
              </VStack>
            </LiquidGlassCard>
          ))}
        </SimpleGrid>
      )}

      {!loading && visibleItems.length > 0 && totalPages > 1 && (
        <HStack justify="center" spacing={4}>
          <IconButton
            aria-label="上一页"
            icon={<ChevronLeft size={16} />}
            size="sm"
            isDisabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          />
          <Text fontSize="sm">{currentPage} / {totalPages}</Text>
          <IconButton
            aria-label="下一页"
            icon={<ChevronRight size={16} />}
            size="sm"
            isDisabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
          />
        </HStack>
      )}
    </VStack>
  );
}
