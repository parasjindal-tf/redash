import React from "react";
import PropTypes from "prop-types";
import Button from "antd/lib/button";
import FolderAddOutlinedIcon from "@ant-design/icons/FolderAddOutlined";
import Tooltip from "@/components/Tooltip";
import { manageItemFolders } from "./folderActions";

function folderCountText(count) {
  if (count === 0) {
    return "Not in any folder yet.";
  }
  return `In ${count} ${count === 1 ? "folder" : "folders"}.`;
}

// Row button on the Queries and Dashboards lists (admins only): opens Manage Folders for the item.
// itemType is "queries" or "dashboards". Calls onChange once the folders are saved.
export default function ManageFoldersButton({ itemType, item, onChange }) {
  const itemLabel = itemType === "queries" ? "query" : "dashboard";
  const count = (item.folder_ids || []).length;
  return (
    <Tooltip title={`${folderCountText(count)} Choose which folders this ${itemLabel} is in.`}>
      <Button
        size="small"
        icon={<FolderAddOutlinedIcon aria-hidden="true" />}
        onClick={() => manageItemFolders({ itemType, item }).then(onChange)}
      >
        Manage Folders
      </Button>
    </Tooltip>
  );
}

ManageFoldersButton.propTypes = {
  itemType: PropTypes.oneOf(["queries", "dashboards"]).isRequired,
  item: PropTypes.shape({
    id: PropTypes.number.isRequired,
    name: PropTypes.string,
    folder_ids: PropTypes.arrayOf(PropTypes.number),
  }).isRequired,
  onChange: PropTypes.func.isRequired,
};
