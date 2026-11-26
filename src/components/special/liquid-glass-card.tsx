"use client";
import { Box, BoxProps, useColorModeValue } from "@chakra-ui/react";
import { getBorderGlowStyle } from "@/hooks/use-glow-effect";
import { useMemo } from "react";
import { useLiquidGlassSurface } from "./use-liquid-glass-surface";

interface LiquidGlassCardProps extends BoxProps {
  children: React.ReactNode;
  className?: string;
  isDashed?: boolean;
  /** 是否显示玻璃边框辉光（白边），默认 true */
  glow?: boolean;
}

export function LiquidGlassCard({
  children,
  className,
  isDashed = false,
  glow = true,
  ...props
}: LiquidGlassCardProps) {
  const surface = useLiquidGlassSurface();
  const glassOn = surface.enabled;
  const glassBgColor = surface.background;
  const glassBorderColor = surface.border;
  const glowColor = useColorModeValue("rgba(255,255,255,0.8)", "rgba(255,255,255,0.5)");
  const defaultBg = useColorModeValue("white", "#111111");
  const defaultBorder = useColorModeValue("gray.200", "#333333");

  const cardStyles = useMemo(() => {
    const base: any = {
      bg: glassOn ? glassBgColor : defaultBg,
      borderRadius: "3xl" as const,
      border: isDashed ? "1px dashed" : "1px solid",
      borderColor: glassOn ? glassBorderColor : defaultBorder,
      backdropFilter: surface.backdropFilter,
      WebkitBackdropFilter: surface.backdropFilter,
      boxShadow: surface.shadow,
      backgroundImage: surface.sheen,
      backgroundClip: "padding-box",
      transition: "background 0.45s, border-color 0.45s, backdrop-filter 0.45s",
    };
    return base;
  }, [surface.backdropFilter, surface.shadow, surface.sheen, glassOn, glassBgColor, glassBorderColor, defaultBg, defaultBorder, isDashed]);

  const borderGlowStyle = useMemo(() => getBorderGlowStyle(glowColor), [glowColor]);

  return (
    <Box
      className={`jelly-bounce-card${className ? ` ${className}` : ""}`}
      {...cardStyles}
      position="relative"
      overflow="visible"
      {...props}
    >
      {glow && (
        <Box
          style={borderGlowStyle}
          opacity={glassOn ? 1 : 0}
          transition="opacity 0.45s cubic-bezier(0.4, 0, 0.2, 1)"
        />
      )}
      {children}
    </Box>
  );
}
