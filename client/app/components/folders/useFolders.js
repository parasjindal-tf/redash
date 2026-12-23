import { useCallback, useEffect, useRef, useState } from "react";
import Folder from "@/services/folder";

// Loads the folders the current user can open. Returns [folders, reload]; folders is null until loaded.
export default function useFolders() {
  const [folders, setFolders] = useState(null);
  const isMountedRef = useRef(true);

  const reload = useCallback(
    () =>
      Folder.query().then((data) => {
        if (isMountedRef.current) {
          setFolders(data);
        }
      }),
    []
  );

  useEffect(() => {
    isMountedRef.current = true;
    reload();
    return () => {
      isMountedRef.current = false;
    };
  }, [reload]);

  return [folders, reload];
}
