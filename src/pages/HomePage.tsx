import { Box, Text, Flex, Button, SimpleGrid, Collapse, useColorModeValue } from "@chakra-ui/react";
import { useAdaptiveTextColor } from "@/hooks/use-adaptive-text-color";
import { useTranslation } from "react-i18next";
import GameLauncher from "@/components/GameLauncher";
import { TodayPopularity, useTodayPopularityEnabled } from "@/components/TodayPopularity";
import { AnnouncementCard, useAnnouncementEnabled } from "@/components/AnnouncementCard";
import { RandomQuote, useRandomQuoteEnabled } from "@/components/RandomQuote";
import { useState, useEffect, useRef } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import HardwareModelCard from "@/components/HardwareModelCard";
import GameWinKeyCard from "@/components/GameWinKeyCard";
import RandomImageCard, { useRandomImageEnabled } from "@/components/RandomImageCard";
import { FeedbackCard, DocsCard, useFeedbackEnabled, useDocsCardEnabled } from "@/components/FeedbackCards";
import { store } from "@/lib/store";
import { getGreeting, rollEasterEgg, EASTER_EGG_TEXT } from "@/lib/greetings";
import { invoke } from "@tauri-apps/api/core";
import { useLiquidGlassSurface } from "@/components/special/use-liquid-glass-surface";

/**
 * 将问候语末尾的颜文字/表情块拆出来，用于整体换行（nowrap），
 * 避免颜文字被折行拆成上下两行。找不到颜文字起始括号时原样返回。
 */
function splitEmojiBlock(text: string): { main: string; emoji: string } {
  const startChars = ["(", "（", "[", "【", "｟", "〘", "「", "『", "［"];
  let pos = -1;
  for (const c of startChars) {
    const idx = text.lastIndexOf(c);
    if (idx > pos) pos = idx;
  }
  if (pos <= 0) return { main: text, emoji: "" };
  return { main: text.slice(0, pos).trimEnd(), emoji: text.slice(pos) };
}

export default function HomePage() {
  const { t } = useTranslation();
  const adaptiveTextColor = useAdaptiveTextColor();
  const surface = useLiquidGlassSurface();
  const [greetingText, setGreetingText] = useState("");
  const usernameRef = useRef("");
  const [gameLauncherEnabled, setGameLauncherEnabled] = useState(true);
  const [homeHardwareModelEnabled, setHomeHardwareModelEnabled] = useState(true);
  const [gameWinKeyCardEnabled, setGameWinKeyCardEnabled] = useState(true);
  const [homeCardsReady, setHomeCardsReady] = useState(false);
  const [showExtraWidgets, setShowExtraWidgets] = useState(false);

  const computeGreeting = () => {
    if (rollEasterEgg()) return EASTER_EGG_TEXT;
    return getGreeting(new Date(), usernameRef.current).text;
  };

  // 本地主页开关全部加载完成后才渲染卡片区域，避免默认值导致的闪烁
  const homeCardsReadyRef = useRef(0);
  const markHomeCardLoaded = () => {
    homeCardsReadyRef.current += 1;
    if (homeCardsReadyRef.current >= 3) setHomeCardsReady(true);
  };

  // 获取用户名：优先使用自定义标题用户名，留空时回退到系统用户名
  useEffect(() => {
    (async () => {
      try {
        const custom = await store.get<string>("luanzhi_home_username");
        if (custom && custom.trim()) {
          usernameRef.current = custom.trim();
        } else {
          const ls = localStorage.getItem("luanzhi_home_username");
          if (ls && ls.trim()) {
            usernameRef.current = ls.trim();
          } else {
            usernameRef.current = await invoke<string>("get_system_username");
          }
        }
      } catch {
        usernameRef.current = "";
      }
      setGreetingText(computeGreeting());
    })();

    const handleUsernameChange = () => {
      (async () => {
        try {
          const custom = await store.get<string>("luanzhi_home_username");
          if (custom && custom.trim()) {
            usernameRef.current = custom.trim();
          } else {
            const ls = localStorage.getItem("luanzhi_home_username");
            usernameRef.current = ls && ls.trim() ? ls.trim() : await invoke<string>("get_system_username");
          }
        } catch {
          usernameRef.current = "";
        }
        setGreetingText(computeGreeting());
      })();
    };

    window.addEventListener("home-username-setting-changed", handleUsernameChange);
    return () => window.removeEventListener("home-username-setting-changed", handleUsernameChange);
  }, []);

  // 每分钟刷新一次，跨时段自动切换问候
  useEffect(() => {
    const timer = setInterval(() => setGreetingText(computeGreeting()), 60000);
    setGreetingText(computeGreeting());
    return () => clearInterval(timer);
  }, []);

  const {
    enabled: todayPopularityEnabled,
    ready: todayPopularityReady,
  } = useTodayPopularityEnabled();
  const { enabled: feedbackEnabled, ready: feedbackReady } = useFeedbackEnabled();
  const { enabled: docsCardEnabled, ready: docsCardReady } = useDocsCardEnabled();
  const { enabled: announcementEnabled, ready: announcementReady } = useAnnouncementEnabled();
  const { enabled: randomQuoteEnabled, ready: randomQuoteReady } = useRandomQuoteEnabled();
  const { enabled: randomImageEnabled, ready: randomImageReady } = useRandomImageEnabled();
  const dividerColor = useColorModeValue("blackAlpha.200", "whiteAlpha.200");
  useEffect(() => {
    (async () => {
      const saved = await store.get<boolean>("luanzhi_game_launcher_enabled");
      if (saved !== null && saved !== undefined) {
        setGameLauncherEnabled(saved);
      } else {
        // 兼容旧 localStorage
        const ls = localStorage.getItem("luanzhi_game_launcher_enabled");
        if (ls !== null) {
          setGameLauncherEnabled(ls === "true");
        }
      }
      markHomeCardLoaded();
    })();

    const handleGameLauncherChange = (e: CustomEvent) => {
      setGameLauncherEnabled(e.detail);
    };

    window.addEventListener("game-launcher-setting-changed", handleGameLauncherChange as EventListener);
    
    return () => {
      window.removeEventListener("game-launcher-setting-changed", handleGameLauncherChange as EventListener);
    };
  }, []);

  useEffect(() => {
    (async () => {
      const saved = await store.get<boolean>("luanzhi_home_hardware_model_enabled");
      if (saved !== null && saved !== undefined) {
        setHomeHardwareModelEnabled(saved);
      } else {
        const ls = localStorage.getItem("luanzhi_home_hardware_model_enabled");
        if (ls !== null) setHomeHardwareModelEnabled(ls === "true");
      }
      markHomeCardLoaded();
    })();

    const handler = (e: CustomEvent) => {
      setHomeHardwareModelEnabled(e.detail);
    };

    window.addEventListener("home-hardware-model-setting-changed", handler as EventListener);
    return () => window.removeEventListener("home-hardware-model-setting-changed", handler as EventListener);
  }, []);

  useEffect(() => {
    (async () => {
      const saved = await store.get<boolean>("luanzhi_game_win_key_card_enabled");
      if (saved !== null && saved !== undefined) {
        setGameWinKeyCardEnabled(saved);
      } else {
        const ls = localStorage.getItem("luanzhi_game_win_key_card_enabled");
        if (ls !== null) setGameWinKeyCardEnabled(ls === "true");
      }
      markHomeCardLoaded();
    })();

    const handler = (e: CustomEvent) => {
      setGameWinKeyCardEnabled(e.detail);
    };

    window.addEventListener("game-win-key-card-setting-changed", handler as EventListener);
    return () => window.removeEventListener("game-win-key-card-setting-changed", handler as EventListener);
  }, []);

  const greeting = greetingText || t("home.title");
  const { main: greetingMain, emoji: greetingEmoji } = splitEmojiBlock(greeting);

  return (
    <Box minH="calc(100vh - 120px)" pt={{ base: 5, md: 7 }} pr={4} pb={8} pl={4} overflowX="hidden">
      <Flex align="center" justify="space-between" gap={4} mb={6}>
        <Text
          as="h1"
          fontSize={{ base: "xl", md: "2xl" }}
          fontWeight="bold"
          color={adaptiveTextColor.text}
          textShadow={adaptiveTextColor.shadow}
          lineHeight="1.4"
          minW={0}
          maxW="calc(100% - 120px)"
          px={3}
          py={1.5}
          borderRadius="full"
          border="1px solid"
          borderColor={surface.border}
          bg={surface.background}
          backdropFilter={surface.backdropFilter}
          sx={{ WebkitBackdropFilter: surface.backdropFilter }}
        >
          {greetingEmoji ? (
            <>
              {greetingMain}
              <span style={{ whiteSpace: "nowrap" }}>{greetingEmoji}</span>
            </>
          ) : (
            greeting
          )}
        </Text>
        <Button
          size="sm"
          variant="ghost"
          borderRadius="full"
          border="1px solid"
          borderColor={surface.border}
          bg={surface.background}
          backdropFilter={surface.backdropFilter}
          sx={{ WebkitBackdropFilter: surface.backdropFilter }}
          _hover={{
            bg: surface.hoverBackground,
          }}
          _active={{
            bg: surface.hoverBackground,
          }}
          flexShrink={0}
          aria-expanded={showExtraWidgets}
          rightIcon={<Box as={showExtraWidgets ? ChevronUp : ChevronDown} boxSize={4} />}
          onClick={() => setShowExtraWidgets((visible) => !visible)}
        >
          {showExtraWidgets ? t("home.fewerWidgets") : t("home.moreWidgets")}
        </Button>
      </Flex>

      <SimpleGrid
        columns={{ base: 1, md: 2, xl: 3 }}
        spacing={4}
        alignItems="start"
      >
        {homeCardsReady && homeHardwareModelEnabled && <HardwareModelCard />}
        {homeCardsReady && gameLauncherEnabled && (
          <Box w="full" maxW="360px">
            <GameLauncher />
          </Box>
        )}
        {homeCardsReady && gameWinKeyCardEnabled && (
          <Box w="full" maxW="360px">
            <GameWinKeyCard />
          </Box>
        )}
      </SimpleGrid>

      <Collapse in={showExtraWidgets} animateOpacity>
        <Flex
          mt={6}
          pt={5}
          borderTop="1px solid"
          borderColor={dividerColor}
          align="flex-start"
          gap={5}
          wrap="wrap"
        >
          <Flex align="flex-start" gap={2} wrap="wrap">
            {todayPopularityReady && todayPopularityEnabled && <TodayPopularity />}
            {announcementReady && announcementEnabled && <AnnouncementCard />}
            {randomQuoteReady && randomQuoteEnabled && <RandomQuote />}
          </Flex>

          <Flex align="stretch" gap={2} wrap="wrap">
            {randomImageReady && randomImageEnabled && <RandomImageCard />}
          </Flex>

          <Flex align="flex-start" gap={2} wrap="wrap">
            {feedbackReady && feedbackEnabled && <FeedbackCard />}
            {docsCardReady && docsCardEnabled && <DocsCard />}
          </Flex>
        </Flex>
      </Collapse>
    </Box>
  );
}
