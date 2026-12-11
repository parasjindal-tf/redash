import { useEffect, useState } from "react";
import notification from "@/services/notification";
import exportDashboardPdf from "../exportDashboardPdf";

// Tables re-render with all rows and charts re-check their size every 100ms (viz-lib resizeObserver) before redrawing
const RENDER_DELAY = 1000;

// Export mode: `body.dashboard-pdf-export` (DashboardPage.less) switches the grid to single column, and
// `isExporting` makes table widgets render all rows. The PDF is generated from that, then the dashboard is restored.
export default function usePdfExport(dashboard) {
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (!isExporting) {
      return undefined;
    }

    let cancelled = false;
    document.body.classList.add("dashboard-pdf-export");
    // react-grid-layout only re-measures its width on window resize
    window.dispatchEvent(new Event("resize"));

    const timer = setTimeout(() => {
      exportDashboardPdf(dashboard)
        .catch((error) => {
          console.error("Dashboard PDF export failed:", error);
          notification.error("PDF export failed", "Could not generate the dashboard PDF.");
        })
        .finally(() => {
          if (!cancelled) setIsExporting(false);
        });
    }, RENDER_DELAY);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.body.classList.remove("dashboard-pdf-export");
      window.dispatchEvent(new Event("resize"));
    };
  }, [isExporting]); // eslint-disable-line react-hooks/exhaustive-deps

  return [isExporting, () => setIsExporting(true)];
}
