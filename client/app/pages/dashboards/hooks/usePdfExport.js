import { useState } from "react";
import notification from "@/services/notification";
import useImmutableCallback from "@/lib/hooks/useImmutableCallback";
import exportDashboardPdf from "../exportDashboardPdf";

// Lets the loading overlay paint before PDF generation keeps the browser busy
const OVERLAY_PAINT_DELAY = 50;

export default function usePdfExport(dashboard, filters, parameters) {
  const [isExporting, setIsExporting] = useState(false);

  const exportPdf = useImmutableCallback(() => {
    if (isExporting) return;
    setIsExporting(true);
    setTimeout(() => {
      exportDashboardPdf(dashboard, { filters, parameters })
        .catch((error) => {
          console.error("Dashboard PDF export failed:", error);
          notification.error("PDF export failed", "Could not generate the dashboard PDF.");
        })
        .finally(() => setIsExporting(false));
    }, OVERLAY_PAINT_DELAY);
  });

  return [isExporting, exportPdf];
}
