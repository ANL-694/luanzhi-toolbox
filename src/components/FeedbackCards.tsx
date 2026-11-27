import { Box, Text, useColorModeValue } from "@chakra-ui/react";
import { FaBook, FaBug } from "react-icons/fa6";
import type { ReactNode } from "react";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useThemeColor } from "@/contexts/theme-color-context";
import { store } from "@/lib/store";

const FEEDBACK_URL = "https://github.com/ANL-694/luanzhi-toolbox/issues";
const DOCS_URL = "https://github.com/ANL-694/luanzhi-toolbox#readme";

async function openExternal(url: string) {
  try {
    await invoke("open_system_browser", { url });
  } catch {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }
}

function useCardEnabled(key: string, event: string) {
  const [state, setState] = useState({ enabled: false, ready: false });

  useEffect(() => {
    (async () => {
      let enabled = true;
      const saved = await store.get<boolean>(key);
      if (saved !== null && saved !== undefined) {
        enabled = saved;
      } else {
        const ls = localStorage.getItem(key);
        if (ls !== null) enabled = ls === "true";
      }
      setState({ enabled, ready: true });
    })();
  }, [key]);

  useEffect(() => {
    const handler = (e: CustomEvent) => setState((s) => ({ ...s, enabled: e.detail }));
    window.addEventListener(event, handler as EventListener);
    return () => window.removeEventListener(event, handler as EventListener);
  }, [event]);

  return state;
}

export function useFeedbackEnabled() {
  return useCardEnabled("luanzhi_feedback_enabled", "feedback-setting-changed");
}

export function useDocsCardEnabled() {
  return useCardEnabled("luanzhi_docs_card_enabled", "docs-card-setting-changed");
}

function FeedbackLinkCard({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  const { getActiveColor } = useThemeColor();
  const titleColor = useColorModeValue("gray.800", "#ffffff");
  const iconBg = useColorModeValue("#f1f2f4", "#262626");

  return (
    <LiquidGlassCard
      className="no-bounce"
      w="80px"
      h="80px"
      p={0}
      gap={1.5}
      display="flex"
      flexDirection="column"
      alignItems="center"
      justifyContent="center"
      cursor="pointer"
      onClick={onClick}
      title={subtitle}
      transition="border-color 0.2s"
      _hover={{ borderColor: getActiveColor() }}
    >
      <Box
        w="34px"
        h="34px"
        borderRadius="lg"
        bg={iconBg}
        display="flex"
        alignItems="center"
        justifyContent="center"
        flexShrink={0}
        overflow="hidden"
      >
        {icon}
      </Box>
      <Text fontSize="xs" fontWeight="medium" color={titleColor} noOfLines={1} maxW="72px" textAlign="center">
        {title}
      </Text>
    </LiquidGlassCard>
  );
}

export function FeedbackCard() {
  const { t } = useTranslation();
  const iconColor = useColorModeValue("#1a202c", "#ffffff");
  return (
    <FeedbackLinkCard
      icon={<FaBug size={18} color={iconColor} />}
      title={t("home.feedbackCard.title")}
      subtitle={t("home.feedbackCard.subtitle")}
      onClick={() => openExternal(FEEDBACK_URL)}
    />
  );
}

export function DocsCard() {
  const { t } = useTranslation();
  const iconColor = useColorModeValue("#1a202c", "#ffffff");
  return (
    <FeedbackLinkCard
      icon={<FaBook size={18} color={iconColor} />}
      title={t("home.docsCard.title")}
      subtitle={t("home.docsCard.subtitle")}
      onClick={() => openExternal(DOCS_URL)}
    />
  );
}
