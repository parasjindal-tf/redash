import { filter, find, includes, map, sortBy, startsWith, toLower, trim, uniq } from "lodash";
import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import Modal from "antd/lib/modal";
import Input from "antd/lib/input";
import Tag from "antd/lib/tag";
import Tree from "antd/lib/tree";
import ArrowRightOutlinedIcon from "@ant-design/icons/ArrowRightOutlined";
import CheckOutlinedIcon from "@ant-design/icons/CheckOutlined";
import DownOutlinedIcon from "@ant-design/icons/DownOutlined";
import FolderFilledIcon from "@ant-design/icons/FolderFilled";
import FolderOpenFilledIcon from "@ant-design/icons/FolderOpenFilled";
import InboxOutlinedIcon from "@ant-design/icons/InboxOutlined";
import PlainButton from "@/components/PlainButton";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";
import LoadingState from "@/components/items-list/components/LoadingState";
import Folder, { buildFolderTree, folderPath, getChildFolders } from "@/services/folder";

import "./SelectFolderDialog.less";

const NO_FOLDER_KEY = "none";

function toKey(folderId) {
  return folderId ? String(folderId) : NO_FOLDER_KEY;
}

function pluralize(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// Keys of the folders that contain the given folder, so the tree can open down to it.
function ancestorKeys(folder) {
  return folder ? map(folder.ancestors, (ancestor) => String(ancestor.id)) : [];
}

function NodeTitle({ title, description, isSelected, isCurrent }) {
  return (
    <span className="select-folder-node">
      <span className="select-folder-node-title">{title}</span>
      {description && <span className="select-folder-node-description">{description}</span>}
      {isCurrent && (
        <Tag className="select-folder-node-tag" color="blue">
          Current
        </Tag>
      )}
      <span className="select-folder-node-check">{isSelected && <CheckOutlinedIcon aria-label="Selected" />}</span>
    </span>
  );
}

NodeTitle.propTypes = {
  title: PropTypes.node.isRequired,
  description: PropTypes.string,
  isSelected: PropTypes.bool.isRequired,
  isCurrent: PropTypes.bool.isRequired,
};

NodeTitle.defaultProps = {
  description: null,
};

function LocationLabel({ folder, noFolderTitle }) {
  if (!folder) {
    return (
      <span className="select-folder-location">
        <InboxOutlinedIcon className="m-r-5" aria-hidden="true" />
        <em>{noFolderTitle}</em>
      </span>
    );
  }
  return (
    <span className="select-folder-location">
      <FolderFilledIcon className="select-folder-location-icon m-r-5" aria-hidden="true" />
      {folderPath(folder)}
    </span>
  );
}

LocationLabel.propTypes = {
  folder: PropTypes.object, // eslint-disable-line react/forbid-prop-types
  noFolderTitle: PropTypes.string.isRequired,
};

LocationLabel.defaultProps = {
  folder: null,
};

// Lets an admin pick a destination folder. Closes with the folder id, or null for "No folder".
function SelectFolderDialog({ dialog, title, okText, noFolderTitle, itemName, selectedFolderId, excludeFolder }) {
  const [folders, setFolders] = useState(null);
  const currentKey = toKey(selectedFolderId);
  const [selectedKey, setSelectedKey] = useState(currentKey);
  const [expandedKeys, setExpandedKeys] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    let isCancelled = false;
    Folder.query().then((data) => {
      if (!isCancelled) {
        // A folder can't be moved into itself or one of its sub-folders.
        const available = excludeFolder ? filter(data, (folder) => !startsWith(folder.path, excludeFolder.path)) : data;
        setFolders(available);
        // Start with the top-level folders open, plus the path down to the current folder.
        const current = find(available, (folder) => String(folder.id) === currentKey);
        setExpandedKeys(
          uniq([...map(getChildFolders(available), (folder) => String(folder.id)), ...ancestorKeys(current)])
        );
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [excludeFolder, currentKey]);

  const search = toLower(trim(searchTerm));
  const parentKeys = useMemo(
    () =>
      map(
        filter(folders, (folder) => getChildFolders(folders, folder.id).length > 0),
        (folder) => String(folder.id)
      ),
    [folders]
  );

  const treeData = useMemo(() => {
    const folderNode = (folder, description) => {
      const key = String(folder.id);
      const isSelected = key === selectedKey;
      return {
        // Top-level rows get no tree connector line.
        className: search || !folder.display_parent_id ? "select-folder-root-node" : null,
        icon: isSelected ? <FolderOpenFilledIcon /> : <FolderFilledIcon />,
        title: (
          <NodeTitle
            title={folder.name}
            description={description}
            isSelected={isSelected}
            isCurrent={key === currentKey}
          />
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
        ...folderNode(
          folder,
          folder.ancestors.length > 0 ? `in ${map(folder.ancestors, "name").join(" › ")}` : "top level"
        ),
      }));
    }

    return [
      {
        key: NO_FOLDER_KEY,
        isLeaf: true,
        icon: <InboxOutlinedIcon />,
        className: "select-folder-root-node select-folder-no-folder",
        title: (
          <NodeTitle
            title={<em>{noFolderTitle}</em>}
            isSelected={selectedKey === NO_FOLDER_KEY}
            isCurrent={currentKey === NO_FOLDER_KEY}
          />
        ),
      },
      ...buildFolderTree(folders || [], (folder) => {
        const subFolderCount = getChildFolders(folders, folder.id).length;
        return folderNode(folder, subFolderCount > 0 ? pluralize(subFolderCount, "sub-folder") : null);
      }),
    ];
  }, [folders, search, selectedKey, currentKey, noFolderTitle]);

  const findFolder = (key) => find(folders, (folder) => String(folder.id) === key);
  const isUnchanged = selectedKey === currentKey;
  const isAllExpanded = parentKeys.length > 0 && parentKeys.every((key) => includes(expandedKeys, key));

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
      width={560}
    >
      {itemName && (
        <p className="m-t-0">
          Choose where to move <strong>{itemName}</strong>.
        </p>
      )}
      <Input.Search
        placeholder="Search folders..."
        aria-label="Search folders"
        allowClear
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
      />
      <div className="select-folder-toolbar">
        <span className="text-muted">
          {search
            ? "Matching folders, with where they are."
            : "Click a folder to choose it. Use the arrows to open sub-folders."}
        </span>
        {!search && parentKeys.length > 0 && (
          <PlainButton
            type="link"
            onClick={() => setExpandedKeys(isAllExpanded ? [] : uniq([...expandedKeys, ...parentKeys]))}
          >
            {isAllExpanded ? "Collapse all" : "Expand all"}
          </PlainButton>
        )}
      </div>
      <div className="select-folder-tree">
        {folders === null ? (
          <LoadingState className="" />
        ) : search && treeData.length === 0 ? (
          <div className="text-muted p-10">No folders match "{trim(searchTerm)}".</div>
        ) : (
          <Tree
            // Search results and the folder tree are different lists: swap them without the collapse animation.
            key={search ? "search" : "tree"}
            className={search ? "select-folder-search-results" : null}
            blockNode
            showIcon
            showLine={{ showLeafIcon: false }}
            switcherIcon={<DownOutlinedIcon />}
            treeData={treeData}
            expandedKeys={search ? [] : expandedKeys}
            onExpand={(keys) => setExpandedKeys(keys)}
            selectedKeys={[selectedKey]}
            onSelect={(keys, { node }) => setSelectedKey(node.key)}
          />
        )}
      </div>
      <div className="select-folder-summary">
        <div className="select-folder-summary-row">
          <span className="select-folder-summary-label">From</span>
          <LocationLabel folder={findFolder(currentKey)} noFolderTitle={noFolderTitle} />
        </div>
        <div className="select-folder-summary-row">
          <span className="select-folder-summary-label">To</span>
          {isUnchanged ? (
            <span className="text-muted">Choose a different folder</span>
          ) : (
            <React.Fragment>
              <ArrowRightOutlinedIcon className="select-folder-summary-arrow" aria-hidden="true" />
              <strong>
                <LocationLabel folder={findFolder(selectedKey)} noFolderTitle={noFolderTitle} />
              </strong>
            </React.Fragment>
          )}
        </div>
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
