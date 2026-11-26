import { Button, Flex, useColorModeValue } from "@chakra-ui/react";
import { Package, TrendingUp, Wrench } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useThemeColor } from "@/contexts/theme-color-context";
import { useLiquidGlassSurface } from "@/components/special/use-liquid-glass-surface";

const sections = [
  { path: "/tools/software", label: "软件工具", icon: Wrench },
  { path: "/tools/builtin", label: "内置工具", icon: Package },
  { path: "/tools/optimization", label: "优化工具", icon: TrendingUp },
];

export function ToolsDirectoryNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { getActiveColor, getContrastTextColor, getHoverColor } = useThemeColor();
  const surface = useLiquidGlassSurface();
  const activePath = sections.find(
    (section) =>
      location.pathname === section.path ||
      location.pathname.startsWith(`${section.path}/`)
  )?.path;
  const activeBg = getActiveColor();
  const activeText = getContrastTextColor();
  const activeHoverBg = getHoverColor(true);
  const inactiveText = useColorModeValue("#1a202c", "#f7fafc");

  return (
    <Flex gap={2} wrap="wrap" mb={5} role="group" aria-label="工具目录">
      {sections.map(({ path, label, icon: Icon }) => (
        <Button
          key={path}
          size="sm"
          borderRadius="full"
          leftIcon={<Icon size={16} />}
          variant={activePath === path ? "solid" : "outline"}
          bg={activePath === path ? activeBg : surface.background}
          color={activePath === path ? activeText : inactiveText}
          borderColor={activePath === path ? activeBg : surface.border}
          backdropFilter={surface.backdropFilter}
          sx={{ WebkitBackdropFilter: surface.backdropFilter }}
          _hover={{
            bg: activePath === path ? activeHoverBg : surface.hoverBackground,
          }}
          _active={{ bg: activeBg, color: activeText }}
          onClick={() => navigate(path)}
          aria-current={activePath === path ? "page" : undefined}
        >
          {label}
        </Button>
      ))}
    </Flex>
  );
}

export default function ToolsDirectoryPage() {
  const navigate = useNavigate();
  const { getActiveColor, getContrastTextColor } = useThemeColor();
  const surface = useLiquidGlassSurface();
  const activeBg = getActiveColor();
  const activeText = getContrastTextColor();
  const inactiveText = useColorModeValue("#1a202c", "#f7fafc");

  return (
    <Flex minH="calc(100vh - 190px)" align="center" justify="center">
      <Flex gap={3} wrap="wrap" justify="center">
        {sections.map(({ path, label, icon: Icon }) => (
          <Button
            key={path}
            minW="180px"
            h="72px"
            borderRadius="full"
            leftIcon={<Icon size={20} />}
            variant="outline"
            bg={surface.background}
            color={inactiveText}
            borderColor={surface.border}
            backdropFilter={surface.backdropFilter}
            sx={{ WebkitBackdropFilter: surface.backdropFilter }}
            _hover={{ bg: surface.hoverBackground, borderColor: activeBg, color: activeText }}
            _active={{ bg: activeBg, color: activeText }}
            onClick={() => navigate(path)}
          >
            {label}
          </Button>
        ))}
      </Flex>
    </Flex>
  );
}
