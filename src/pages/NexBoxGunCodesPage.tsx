import { Box } from "@chakra-ui/react";
import { PageHeader } from "@/components/special/page-header";
import { NexBoxGunLoadoutBrowser } from "./DeltaForcePage";

export default function NexBoxGunCodesPage() {
  return (
    <Box pt={8} pb={8}>
      <PageHeader title="原版改枪码（NexBox）" mb={6} />
      <NexBoxGunLoadoutBrowser />
    </Box>
  );
}
