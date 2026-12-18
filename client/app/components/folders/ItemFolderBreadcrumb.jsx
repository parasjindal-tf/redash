import { includes } from "lodash";
import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import Tooltip from "@/components/Tooltip";
import Folder from "@/services/folder";
import { useCurrentFolder } from "./CurrentFolderContext";
import FolderBreadcrumb from "./FolderBreadcrumb";

import "./ItemFolderBreadcrumb.less";

// Shows a folder path above a query or dashboard title: the folder the user opened it from, or else its first
// folder plus "+N more". folderIds only holds folders the user can open; renders nothing when it's empty.
export default function ItemFolderBreadcrumb({ folderIds }) {
  const { folderId: currentFolderId } = useCurrentFolder();
  const isFromCurrentFolder = includes(folderIds, currentFolderId);
  const folderId = isFromCurrentFolder ? currentFolderId : folderIds[0] || null;
  const otherCount = isFromCurrentFolder ? 0 : folderIds.length - 1;
  const [folder, setFolder] = useState(null);

  useEffect(() => {
    let isCancelled = false;
    setFolder(null);
    if (folderId) {
      Folder.get({ id: folderId })
        .then((data) => {
          if (!isCancelled) {
            setFolder(data);
          }
        })
        .catch(() => {});
    }
    return () => {
      isCancelled = true;
    };
  }, [folderId]);

  if (!folder) {
    return null;
  }

  return (
    <div className="item-folder-breadcrumb">
      <FolderBreadcrumb folder={folder} linkCurrent />
      {otherCount > 0 && (
        <Tooltip title={`Also in ${otherCount} other ${otherCount === 1 ? "folder" : "folders"}`}>
          <span className="item-folder-breadcrumb-more">+{otherCount} more</span>
        </Tooltip>
      )}
    </div>
  );
}

ItemFolderBreadcrumb.propTypes = {
  folderIds: PropTypes.arrayOf(PropTypes.number),
};

ItemFolderBreadcrumb.defaultProps = {
  folderIds: [],
};
