"use client";

import { Box, HStack, Text, useColorModeValue } from "@chakra-ui/react";
import { useThemeColor } from "@/contexts/theme-color-context";
import { useGlowEffect } from "@/hooks/use-glow-effect";
import { useLiquidGlassSurface } from "./use-liquid-glass-surface";

interface LiquidGlassMenuItemProps {
  children: React.ReactNode;
  isActive?: boolean;
  onClick?: () => void;
  icon?: React.ElementType;
}

export function LiquidGlassMenuItem({
  children,
  isActive = false,
  onClick,
  icon: Icon
}: LiquidGlassMenuItemProps) {
  const surface = useLiquidGlassSurface();
  const { getActiveColor, getBorderColor, getContrastTextColor } = useThemeColor();
  const { isHovering, handleMouseMove, handleMouseLeave, handleMouseEnter } = useGlowEffect();

  const activeBg = getActiveColor();
  const activeTextFinal = getContrastTextColor();
  const inactiveText = useColorModeValue("#000000", "#ffffff");
  const glassActiveBorder = getBorderColor();
  const outlineColor = getActiveColor();

  return (
    <Box
      className="jelly-bounce-menu-item"
      onClick={onClick}
      cursor="pointer"
      borderRadius="2xl"
      px={3}
      py={2.5}
      bg={isActive ? activeBg : (isHovering ? surface.hoverBackground : surface.background)}
      border="1px solid"
      borderColor={isActive ? glassActiveBorder : surface.border}
      backdropFilter={surface.backdropFilter}
      boxShadow={surface.shadow}
      position="relative"
      color={isActive ? activeTextFinal : inactiveText}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onMouseEnter={handleMouseEnter}
      sx={{
        WebkitBackdropFilter: surface.backdropFilter,
        transform: "translateZ(0)",
        WebkitTransform: "translateZ(0)",
        WebkitBackfaceVisibility: "hidden",
        backfaceVisibility: "hidden",
        willChange: "auto",
        transition: "background 0.2s ease, border-color 0.2s ease, backdrop-filter 0.2s ease, box-shadow 0.2s ease",
      }}
      _focusVisible={{
        outline: "2px solid",
        outlineColor: outlineColor,
        outlineOffset: "2px"
      }}
    >
      <HStack position="relative" zIndex={1}>
        {Icon && <Icon size={18} />}
        <Text fontSize="sm" fontWeight={isActive ? "semibold" : "normal"}>
          {children}
        </Text>
      </HStack>
    </Box>
  );
}
