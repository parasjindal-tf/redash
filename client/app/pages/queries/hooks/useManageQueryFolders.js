import { extend } from "lodash";
import { useCallback } from "react";
import { manageItemFolders } from "@/components/folders/folderActions";
import useImmutableCallback from "@/lib/hooks/useImmutableCallback";

export default function useManageQueryFolders(query, onChange) {
  const handleChange = useImmutableCallback(onChange);

  return useCallback(() => {
    manageItemFolders({ itemType: "queries", item: query }).then((folderIds) =>
      handleChange(extend(query.clone(), { folder_ids: folderIds }))
    );
  }, [query, handleChange]);
}
