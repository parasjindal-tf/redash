import { find, map } from "lodash";
import React from "react";
import PropTypes from "prop-types";
import Tree from "antd/lib/tree";
import Dropdown from "antd/lib/dropdown";
import Menu from "antd/lib/menu";
import EllipsisOutlinedIcon from "@ant-design/icons/EllipsisOutlined";
import PlusOutlinedIcon from "@ant-design/icons/PlusOutlined";
import PlainButton from "@/components/PlainButton";
import navigateTo from "@/components/ApplicationArea/navigateTo";
import { currentUser } from "@/services/auth";
import { buildFolderTree, urlForFolder } from "@/services/folder";
import { createFolder, deleteFolder, moveFolder, renameFolder } from "./folderActions";

import "./FolderTree.less";

// Folder tree for the Queries / Dashboards list sidebars. Admins also manage folders from here.
export default function FolderTree({ folders, listType, selectedFolderId, onChange }) {
  const isAdmin = currentUser.isAdmin;
  if (!isAdmin && folders.length === 0) {
    return null;
  }

  const selectedFolder = find(folders, { id: selectedFolderId });
  // Open the tree down to the selected folder.
  const expandedKeys = selectedFolder ? map(selectedFolder.path.split("/").filter(Boolean), String) : [];

  function runAction(action, folder) {
    const actions = {
      newFolder: () => createFolder(folder),
      rename: () => renameFolder(folder),
      move: () => moveFolder(folder),
      delete: () =>
        deleteFolder(folder).then(() => {
          if (folder.id === selectedFolderId) {
            navigateTo(listType);
          }
        }),
    };
    actions[action]().then(onChange);
  }

  function renderTitle(folder) {
    if (!isAdmin) {
      return folder.name;
    }
    return (
      <span className="folder-tree-node">
        <span className="folder-tree-node-name">{folder.name}</span>
        <Dropdown
          trigger={["click"]}
          overlay={
            <Menu
              onClick={({ key, domEvent }) => {
                domEvent.stopPropagation();
                runAction(key, folder);
              }}
            >
              <Menu.Item key="newFolder">New Sub-folder</Menu.Item>
              <Menu.Item key="rename">Rename</Menu.Item>
              <Menu.Item key="move">Move</Menu.Item>
              <Menu.Divider />
              <Menu.Item key="delete">Delete</Menu.Item>
            </Menu>
          }
        >
          <PlainButton
            className="folder-tree-node-actions"
            onClick={(event) => event.stopPropagation()}
            aria-label={`Actions for folder ${folder.name}`}
          >
            <EllipsisOutlinedIcon aria-hidden="true" />
          </PlainButton>
        </Dropdown>
      </span>
    );
  }

  return (
    <div className="tags-list folder-tree m-b-10">
      <div className="tags-list-title">
        <span className="tags-list-label">Folders</span>
        {isAdmin && (
          <PlainButton type="link" onClick={() => createFolder().then(onChange)}>
            <PlusOutlinedIcon aria-hidden="true" />
            New Folder
          </PlainButton>
        )}
      </div>
      <div className="tiled p-t-5 p-b-5">
        {folders.length === 0 ? (
          <div className="text-muted p-l-10 p-r-10">No folders yet.</div>
        ) : (
          <Tree
            blockNode
            treeData={buildFolderTree(folders, renderTitle)}
            defaultExpandedKeys={expandedKeys}
            selectedKeys={selectedFolder ? [String(selectedFolder.id)] : []}
            onSelect={(keys, { node }) => navigateTo(keys.length > 0 ? urlForFolder(node.folder, listType) : listType)}
          />
        )}
      </div>
    </div>
  );
}

FolderTree.propTypes = {
  folders: PropTypes.arrayOf(PropTypes.object).isRequired,
  listType: PropTypes.oneOf(["queries", "dashboards"]).isRequired,
  selectedFolderId: PropTypes.number,
  onChange: PropTypes.func,
};

FolderTree.defaultProps = {
  selectedFolderId: null,
  onChange: () => {},
};
