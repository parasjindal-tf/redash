import { filter, find, includes, map, sortBy, startsWith, toLower, trim } from "lodash";
import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import Modal from "antd/lib/modal";
import Input from "antd/lib/input";
import Tag from "antd/lib/tag";
import Tree from "antd/lib/tree";
import CheckOutlinedIcon from "@ant-design/icons/CheckOutlined";
import FolderFilledIcon from "@ant-design/icons/FolderFilled";
import FolderOpenFilledIcon from "@ant-design/icons/FolderOpenFilled";
import InboxOutlinedIcon from "@ant-design/icons/InboxOutlined";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";
import LoadingState from "@/components/items-list/components/LoadingState";
import Folder, { buildFolderTree, folderPath } from "@/services/folder";

import "./SelectFolderDialog.less";

const NO_FOLDER_KEY = "none";

function toKey(folderId) {
  return folderId ? String(folderId) : NO_FOLDER_KEY;
}

function NodeTitle({ title, subtitle, isSelected, isCurrent }) {
  return (
    <span className="select-folder-node">
      <span className="select-folder-node-title">
        {title}
        {subtitle && <span className="select-folder-node-subtitle">{subtitle}</span>}
      </span>
      {isCurrent && <Tag className="select-folder-node-tag">Current</Tag>}
      {isSelected && <CheckOutlinedIcon className="select-folder-node-check" aria-label="Selected" />}
    </span>
  );
}

NodeTitle.propTypes = {
  title: PropTypes.node.isRequired,
  subtitle: PropTypes.string,
  isSelected: PropTypes.bool.isRequired,
  isCurrent: PropTypes.bool.isRequired,
};

NodeTitle.defaultProps = {
  subtitle: null,
};

// Lets an admin pick a destination folder. Closes with the folder id, or null for "No folder".
function SelectFolderDialog({ dialog, title, okText, noFolderTitle, itemName, selectedFolderId, excludeFolder }) {
  const [folders, setFolders] = useState(null);
  const currentKey = toKey(selectedFolderId);
  const [selectedKey, setSelectedKey] = useState(currentKey);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    let isCancelled = false;
    Folder.query().then((data) => {
      if (!isCancelled) {
        // A folder can't be moved into itself or one of its sub-folders.
        setFolders(excludeFolder ? filter(data, (folder) => !startsWith(folder.path, excludeFolder.path)) : data);
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [excludeFolder]);

  const search = toLower(trim(searchTerm));

  const treeData = useMemo(() => {
    const folderNode = (folder, subtitle = null) => {
      const key = String(folder.id);
      const isSelected = key === selectedKey;
      return {
        icon: isSelected ? <FolderOpenFilledIcon /> : <FolderFilledIcon />,
        title: (
          <NodeTitle title={folder.name} subtitle={subtitle} isSelected={isSelected} isCurrent={key === currentKey} />
        ),
      };
    };

    if (search) {
      // Flat list of matches, each with its full path so same-named folders can be told apart.
      const matches = sortBy(
        filter(folders, (folder) => includes(toLower(folder.name), search)),
        (folder) => toLower(folderPath(folder))
      );
      return map(matches, (folder) => ({
        key: String(folder.id),
        isLeaf: true,
        ...folderNode(folder, folder.ancestors.length > 0 ? folderPath(folder) : null),
      }));
    }

    return [
      {
        key: NO_FOLDER_KEY,
        isLeaf: true,
        icon: <InboxOutlinedIcon />,
        title: (
          <NodeTitle
            title={<em>{noFolderTitle}</em>}
            isSelected={selectedKey === NO_FOLDER_KEY}
            isCurrent={currentKey === NO_FOLDER_KEY}
          />
        ),
      },
      ...buildFolderTree(folders || [], (folder) => folderNode(folder)),
    ];
  }, [folders, search, selectedKey, currentKey, noFolderTitle]);

  const selectedFolder = find(folders, (folder) => String(folder.id) === selectedKey);
  const isUnchanged = selectedKey === currentKey;

  function save() {
    dialog.close(selectedKey === NO_FOLDER_KEY ? null : parseInt(selectedKey, 10));
  }

  return (
    <Modal
      {...dialog.props}
      title={title}
      okText={okText}
      onOk={save}
      okButtonProps={{
        ...dialog.props.okButtonProps,
        disabled: dialog.props.okButtonProps.disabled || isUnchanged || folders === null,
      }}
      wrapClassName="select-folder-dialog"
    >
      {itemName && (
        <p className="m-t-0">
          Choose where to move <strong>{itemName}</strong>.
        </p>
      )}
      <Input.Search
        className="m-b-10"
        placeholder="Search folders..."
        aria-label="Search folders"
        allowClear
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
      />
      <div className="select-folder-tree">
        {folders === null ? (
          <LoadingState className="" />
        ) : search && treeData.length === 0 ? (
          <div className="text-muted p-10">No folders match "{trim(searchTerm)}".</div>
        ) : (
          <Tree
            key={search ? "search" : "tree"}
            blockNode
            showIcon
            defaultExpandAll
            treeData={treeData}
            selectedKeys={[selectedKey]}
            onSelect={(keys, { node }) => setSelectedKey(node.key)}
          />
        )}
      </div>
      <div className="select-folder-destination">
        <span className="text-muted">Destination: </span>
        <strong>{selectedFolder ? folderPath(selectedFolder) : noFolderTitle}</strong>
        {isUnchanged && <span className="text-muted"> (already here)</span>}
      </div>
    </Modal>
  );
}

SelectFolderDialog.propTypes = {
  dialog: DialogPropType.isRequired,
  title: PropTypes.string,
  okText: PropTypes.string,
  noFolderTitle: PropTypes.string,
  itemName: PropTypes.string,
  selectedFolderId: PropTypes.number,
  excludeFolder: PropTypes.shape({ path: PropTypes.string }),
};

SelectFolderDialog.defaultProps = {
  title: "Move to Folder",
  okText: "Move",
  noFolderTitle: "No folder",
  itemName: null,
  selectedFolderId: null,
  excludeFolder: null,
};

export default wrapDialog(SelectFolderDialog);
