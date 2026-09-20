import { has } from "lodash";
import { useEffect, useState } from "react";
import location from "@/services/location";

export default function useFullscreenHandler() {
  const initialMode = has(location.search, "presentation")
    ? 2
    : has(location.search, "fullscreen")
    ? 1
    : 0;
  const [fullscreenMode, setFullscreenMode] = useState(initialMode);

  useEffect(() => {
    document.body.classList.toggle("headless", fullscreenMode >= 1);
    document.body.classList.toggle("presentation", fullscreenMode >= 2);
    location.setSearch(
      {
        fullscreen: fullscreenMode === 1 ? true : null,
        presentation: fullscreenMode === 2 ? true : null,
      },
      true
    );
  }, [fullscreenMode]);

  const fullscreen = fullscreenMode >= 1;
  const toggleFullscreen = () => setFullscreenMode((mode) => (mode + 1) % 3);
  return [fullscreen, toggleFullscreen];
}
