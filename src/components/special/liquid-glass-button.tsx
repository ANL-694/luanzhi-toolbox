"use client";

import { Button, useColorModeValue } from "@chakra-ui/react";
import { useThemeColor } from "@/contexts/theme-color-context";
import { hexToRgba } from "@/lib/color-utils";
import { useLiquidGlassSurface } from "./use-liquid-glass-surface";

interface LiquidGlassButtonProps {
  children: React.ReactNode;
  className?: string;
  [key: string]: any;
}

export function LiquidGlassButton({ children, className, ...props }: LiquidGlassButtonProps) {
  const surface = useLiquidGlassSurface();
  const { getActiveColor, getHoverColor, getContrastTextColor } = useThemeColor();

  const glassBorderColor = useColorModeValue("rgba(255,255,255,0.3)", "rgba(255,255,255,0.15)");
  const activeColor = getActiveColor();
  const buttonBg = surface.enabled ? hexToRgba(activeColor, 0.78) : activeColor;
  const buttonHoverBg = surface.enabled ? hexToRgba(activeColor, 0.92) : getHoverColor(true);

  return (
    <Button
      className={`jelly-bounce-button${className ? ` ${className}` : ""}`}
      bg={buttonBg}
      color={getContrastTextColor()}
      border="1px solid"
      borderColor={surface.enabled ? glassBorderColor : activeColor}
      backdropFilter={surface.backdropFilter}
      sx={{
        WebkitBackdropFilter: surface.backdropFilter,
        transform: "translateZ(0)",
        WebkitTransform: "translateZ(0)",
        WebkitBackfaceVisibility: "hidden",
        backfaceVisibility: "hidden",
        willChange: "auto",
        transition: "border-color 0.45s cubic-bezier(0.4, 0, 0.2, 1), backdrop-filter 0.45s cubic-bezier(0.4, 0, 0.2, 1)",
      }}
      _hover={{
        bg: buttonHoverBg,
      }}
      {...props}
    >
      {children}
    </Button>
  );
}
