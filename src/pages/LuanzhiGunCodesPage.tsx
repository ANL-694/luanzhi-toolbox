import { Box } from "@chakra-ui/react";
import { PageHeader } from "@/components/special/page-header";
import { LuanzhiGunLoadoutBrowser } from "./DeltaForcePage";

export default function LuanzhiGunCodesPage() {
  return (
    <Box pt={8} pb={8}>
      <PageHeader title="原版改枪码（Luanzhi）" mb={6} />
      <LuanzhiGunLoadoutBrowser />
    </Box>
  );
}
