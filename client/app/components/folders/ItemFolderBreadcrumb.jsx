import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import Folder from "@/services/folder";
import FolderBreadcrumb from "./FolderBreadcrumb";

import "./ItemFolderBreadcrumb.less";

// Shows which folder a query or dashboard is in, above its title. Renders nothing when the item isn't in
// a folder, or when the user can't open the folder (e.g. an owner whose item sits in a folder hidden from them).
export default function ItemFolderBreadcrumb({ folderId }) {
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

  return <FolderBreadcrumb className="item-folder-breadcrumb" folder={folder} linkCurrent />;
}

ItemFolderBreadcrumb.propTypes = {
  folderId: PropTypes.number,
};

ItemFolderBreadcrumb.defaultProps = {
  folderId: null,
};
