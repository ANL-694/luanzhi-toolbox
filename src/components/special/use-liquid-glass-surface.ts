import { useColorModeValue } from "@chakra-ui/react";
import { useBackground } from "@/contexts/background-context";

/**
 * 所有玻璃表面共用的状态与视觉令牌。
 */
export function useLiquidGlassSurface() {
  const { liquidGlassEnabled, liquidGlassBlur } = useBackground();
  const enabled = liquidGlassEnabled;
  const blur = enabled ? (liquidGlassEnabled ? liquidGlassBlur : 18) : 0;

  const background = useColorModeValue(
    enabled ? "rgba(255,255,255,0.66)" : "white",
    enabled ? "rgba(15,23,42,0.60)" : "#111111",
  );
  const hoverBackground = useColorModeValue(
    enabled ? "rgba(255,255,255,0.78)" : "gray.50",
    enabled ? "rgba(15,23,42,0.72)" : "#1a1a1a",
  );
  const border = useColorModeValue(
    enabled ? "rgba(255,255,255,0.68)" : "gray.200",
    enabled ? "rgba(255,255,255,0.16)" : "#333333",
  );
  const shadow = useColorModeValue(
    enabled
      ? "0 14px 34px rgba(15,23,42,0.10), inset 0 1px 0 rgba(255,255,255,0.72)"
      : undefined,
    enabled
      ? "0 16px 36px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.12)"
      : undefined,
  );
  const sheen = useColorModeValue(
    enabled
      ? "linear-gradient(135deg, rgba(255,255,255,0.34), rgba(255,255,255,0.08) 54%, rgba(255,255,255,0.16))"
      : undefined,
    enabled
      ? "linear-gradient(135deg, rgba(255,255,255,0.10), rgba(255,255,255,0.02) 54%, rgba(255,255,255,0.06))"
      : undefined,
  );
  const backdropFilter = enabled ? `blur(${blur}px) saturate(1.18)` : "none";

  return {
    enabled,
    blur,
    background,
    hoverBackground,
    border,
    shadow,
    sheen,
    backdropFilter,
  };
}
