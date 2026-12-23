import React from "react";
import PropTypes from "prop-types";
import Dropdown from "antd/lib/dropdown";
import Menu from "antd/lib/menu";
import EllipsisOutlinedIcon from "@ant-design/icons/EllipsisOutlined";
import PlainButton from "@/components/PlainButton";
import {
  createFolder,
  deleteFolder,
  manageItemFolders,
  moveFolder,
  removeItemsFromFolder,
  renameFolder,
} from "@/components/folders/folderActions";

function itemIds(entry) {
  return {
    queryIds: entry.type === "query" ? [entry.item.id] : [],
    dashboardIds: entry.type === "dashboard" ? [entry.item.id] : [],
  };
}

// Admin "…" menu for a folder, dashboard or query shown on the Folders page. Calls onChange once saved.
// currentFolder is the folder being viewed (null at the top level).
export default function FolderEntryActions({ entry, currentFolder, onChange }) {
  const actions = {
    newFolder: () => createFolder(entry.folder),
    rename: () => renameFolder(entry.folder),
    moveFolder: () => moveFolder(entry.folder),
    delete: () => deleteFolder(entry.folder),
    manageFolders: () =>
      manageItemFolders({ itemType: entry.type === "query" ? "queries" : "dashboards", item: entry.item }),
    removeItem: () => removeItemsFromFolder(currentFolder, itemIds(entry)),
  };

  const menu =
    entry.type === "folder" ? (
      <Menu onClick={({ key }) => actions[key]().then(onChange)}>
        <Menu.Item key="newFolder">New Sub-folder</Menu.Item>
        <Menu.Item key="rename">Rename</Menu.Item>
        <Menu.Item key="moveFolder">Move</Menu.Item>
        <Menu.Divider />
        <Menu.Item key="delete">Delete</Menu.Item>
      </Menu>
    ) : (
      <Menu onClick={({ key }) => actions[key]().then(onChange)}>
        <Menu.Item key="manageFolders">Manage Folders</Menu.Item>
        {currentFolder && <Menu.Item key="removeItem">Remove from this folder</Menu.Item>}
      </Menu>
    );

  return (
    <Dropdown trigger={["click"]} placement="bottomRight" overlay={menu}>
      <PlainButton className="folder-entry-actions" aria-label={`Actions for ${entry.name}`}>
        <EllipsisOutlinedIcon aria-hidden="true" />
      </PlainButton>
    </Dropdown>
  );
}

FolderEntryActions.propTypes = {
  entry: PropTypes.shape({
    type: PropTypes.oneOf(["folder", "dashboard", "query"]).isRequired,
    name: PropTypes.string.isRequired,
    folder: PropTypes.object,
    item: PropTypes.object,
  }).isRequired,
  currentFolder: PropTypes.object, // eslint-disable-line react/forbid-prop-types
  onChange: PropTypes.func.isRequired,
};

FolderEntryActions.defaultProps = {
  currentFolder: null,
};
