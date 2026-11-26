"use client";

import { Box, BoxProps, useColorModeValue } from "@chakra-ui/react";
import { useGlowEffect, getBorderGlowStyle } from "@/hooks/use-glow-effect";
import { useLiquidGlassSurface } from "./use-liquid-glass-surface";

interface LiquidGlassToolCardProps extends BoxProps {
  children: React.ReactNode;
  onClick?: () => void;
  cursor?: string;
  isDashed?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
}

export function LiquidGlassToolCard({
  children,
  onClick,
  cursor = "pointer",
  isDashed = false,
  className,
  size = "sm",
  ...props
}: LiquidGlassToolCardProps) {
  const surface = useLiquidGlassSurface();
  const { mouseX, mouseY, isHovering, handleMouseMove, handleMouseLeave, handleMouseEnter } = useGlowEffect();

  const glowColor = useColorModeValue("rgba(255,255,255,0.8)", "rgba(255,255,255,0.5)");
  const padding = size === "sm" ? 3 : size === "md" ? 4 : 5;
  const borderRadius = size === "sm" ? "2xl" : "3xl";

  if (!surface.enabled) {
    return (
      <Box
        className={`jelly-bounce-tool-card${className ? ` ${className}` : ""}`}
        onClick={onClick}
        cursor={cursor}
        bg={surface.background}
        borderRadius={borderRadius}
        p={padding}
        border={isDashed ? "1px dashed" : "1px solid"}
        borderColor={surface.border}
        _hover={{ bg: surface.hoverBackground }}
        transition="all 0.2s"
        sx={{
          transform: "translateZ(0)",
          WebkitTransform: "translateZ(0)",
          WebkitBackfaceVisibility: "hidden",
          backfaceVisibility: "hidden",
          willChange: "auto",
        }}
        {...props}
      >
        {children}
      </Box>
    );
  }

  return (
    <Box
      className={`jelly-bounce-tool-card${className ? ` ${className}` : ""}`}
      onClick={onClick}
      cursor={cursor}
      bg={isHovering ? surface.hoverBackground : surface.background}
      borderRadius={borderRadius}
      p={padding}
      border={isDashed ? "1px dashed" : "1px solid"}
      borderColor={surface.border}
      backdropFilter={surface.backdropFilter}
      WebkitBackdropFilter={surface.backdropFilter}
      boxShadow={surface.shadow}
      backgroundImage={surface.sheen}
      backgroundClip="padding-box"
      transition="background 0.45s cubic-bezier(0.4, 0, 0.2, 1), border-color 0.45s cubic-bezier(0.4, 0, 0.2, 1), backdrop-filter 0.45s cubic-bezier(0.4, 0, 0.2, 1)"
      position="relative"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onMouseEnter={handleMouseEnter}
      sx={{
        transform: "translateZ(0)",
        WebkitTransform: "translateZ(0)",
        WebkitBackfaceVisibility: "hidden",
        backfaceVisibility: "hidden",
        willChange: "auto",
      }}
      {...props}
    >
      <Box style={getBorderGlowStyle(glowColor)} />
      {children}
    </Box>
  );
}
