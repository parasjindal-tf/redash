import { extend } from "lodash";
import { useCallback } from "react";
import { moveItemsToFolder } from "@/components/folders/folderActions";
import useImmutableCallback from "@/lib/hooks/useImmutableCallback";

export default function useMoveQueryToFolder(query, onChange) {
  const handleChange = useImmutableCallback(onChange);

  return useCallback(() => {
    moveItemsToFolder({ queryIds: [query.id], currentFolderId: query.folder_id, itemName: query.name }).then(
      (folderId) => handleChange(extend(query.clone(), { folder_id: folderId }))
    );
  }, [query, handleChange]);
}
