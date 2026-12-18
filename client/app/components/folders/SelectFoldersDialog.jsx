import { filter, find, includes, isEqual, map, sortBy, toLower, trim, uniq, without } from "lodash";
import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import Modal from "antd/lib/modal";
import Input from "antd/lib/input";
import Tree from "antd/lib/tree";
import CloseOutlinedIcon from "@ant-design/icons/CloseOutlined";
import DownOutlinedIcon from "@ant-design/icons/DownOutlined";
import FolderFilledIcon from "@ant-design/icons/FolderFilled";
import PlainButton from "@/components/PlainButton";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";
import LoadingState from "@/components/items-list/components/LoadingState";
import Folder, { buildFolderTree, folderPath, getChildFolders } from "@/services/folder";

import "./SelectFolderDialog.less";
import "./SelectFoldersDialog.less";

function pluralize(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function NodeTitle({ title, description }) {
  return (
    <span className="select-folder-node">
      <span className="select-folder-node-title">{title}</span>
      {description && <span className="select-folder-node-description">{description}</span>}
    </span>
  );
}

NodeTitle.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.string,
};

NodeTitle.defaultProps = {
  description: null,
};

// Folder tree with a tick box per folder, for choosing several folders. Closes with the ticked folder ids.
// lockedFolderIds are shown ticked and can't be changed (e.g. folders a group already has); they're left out of
// the result.
function SelectFoldersDialog({
  dialog,
  title,
  okText,
  description,
  folderIds,
  lockedFolderIds,
  chosenLabel,
  noneChosenText,
}) {
  const [folders, setFolders] = useState(null);
  const initialKeys = useMemo(() => map(folderIds, String), [folderIds]);
  const lockedKeys = useMemo(() => map(lockedFolderIds, String), [lockedFolderIds]);
  const [checkedKeys, setCheckedKeys] = useState(initialKeys);
  const [expandedKeys, setExpandedKeys] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    let isCancelled = false;
    Folder.query().then((data) => {
      if (!isCancelled) {
        setFolders(data);
        // Start with the top-level folders open, plus the paths down to the folders the item is in.
        const chosenAncestors = map(
          filter(data, (folder) => includes(initialKeys, String(folder.id))),
          (folder) => map(folder.ancestors, (ancestor) => String(ancestor.id))
        );
        setExpandedKeys(
          uniq([...map(getChildFolders(data), (folder) => String(folder.id)), ...[].concat(...chosenAncestors)])
        );
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [initialKeys]);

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
    const folderNode = (folder, nodeDescription) => ({
      className: search || !folder.display_parent_id ? "select-folder-root-node" : null,
      icon: <FolderFilledIcon />,
      title: <NodeTitle title={folder.name} description={nodeDescription} />,
      disableCheckbox: includes(lockedKeys, String(folder.id)),
    });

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

    return buildFolderTree(folders || [], (folder) => {
      const subFolderCount = getChildFolders(folders, folder.id).length;
      return folderNode(folder, subFolderCount > 0 ? pluralize(subFolderCount, "sub-folder") : null);
    });
  }, [folders, search, lockedKeys]);

  const toggle = (key) => {
    if (!includes(lockedKeys, key)) {
      setCheckedKeys((keys) => (includes(keys, key) ? without(keys, key) : [...keys, key]));
    }
  };

  // Folders the item will be in, by full path. Folders the user can't see are left out of the list.
  const chosenFolders = sortBy(
    filter(map(checkedKeys, (key) => find(folders, (folder) => String(folder.id) === key))),
    (folder) => toLower(folderPath(folder))
  );
  const isUnchanged = isEqual(sortBy(checkedKeys), sortBy(initialKeys));
  const isAllExpanded = parentKeys.length > 0 && parentKeys.every((key) => includes(expandedKeys, key));

  return (
    <Modal
      {...dialog.props}
      title={title}
      okText={okText}
      onOk={() => dialog.close(map(checkedKeys, (key) => parseInt(key, 10)))}
      okButtonProps={{
        ...dialog.props.okButtonProps,
        disabled: dialog.props.okButtonProps.disabled || isUnchanged || folders === null,
      }}
      wrapClassName="select-folder-dialog select-folders-dialog"
      width={560}
    >
      {description && <p className="m-t-0">{description}</p>}
      <Input.Search
        placeholder="Search folders..."
        aria-label="Search folders"
        allowClear
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
      />
      <div className="select-folder-toolbar">
        <span className="text-muted">
          {search ? "Matching folders, with where they are." : "Use the arrows to open sub-folders."}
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
        ) : treeData.length === 0 ? (
          <div className="text-muted p-10">
            {search ? `No folders match "${trim(searchTerm)}".` : "There are no folders yet."}
          </div>
        ) : (
          <Tree
            // Search results and the folder tree are different lists: swap them without the collapse animation.
            key={search ? "search" : "tree"}
            className={search ? "select-folder-search-results" : null}
            blockNode
            checkable
            // A folder and its sub-folders are ticked separately.
            checkStrictly
            showIcon
            showLine={{ showLeafIcon: false }}
            switcherIcon={<DownOutlinedIcon />}
            treeData={treeData}
            expandedKeys={search ? [] : expandedKeys}
            onExpand={(keys) => setExpandedKeys(keys)}
            checkedKeys={{ checked: uniq([...checkedKeys, ...lockedKeys]), halfChecked: [] }}
            onCheck={(keys, { node }) => toggle(node.key)}
            selectedKeys={[]}
            onSelect={(keys, { node }) => toggle(node.key)}
          />
        )}
      </div>
      <div className="select-folder-summary">
        {chosenFolders.length === 0 ? (
          <span className="text-muted">{noneChosenText}</span>
        ) : (
          <React.Fragment>
            <div className="text-muted m-b-5">{chosenLabel(chosenFolders.length)}</div>
            <ul className="select-folders-chosen">
              {map(chosenFolders, (folder) => (
                <li key={folder.id}>
                  <FolderFilledIcon className="select-folder-location-icon m-r-5" aria-hidden="true" />
                  <span className="select-folders-chosen-path">{folderPath(folder)}</span>
                  <PlainButton
                    className="select-folders-chosen-remove"
                    aria-label={`Remove from ${folder.name}`}
                    title="Remove"
                    onClick={() => toggle(String(folder.id))}
                  >
                    <CloseOutlinedIcon aria-hidden="true" />
                  </PlainButton>
                </li>
              ))}
            </ul>
          </React.Fragment>
        )}
      </div>
    </Modal>
  );
}

SelectFoldersDialog.propTypes = {
  dialog: DialogPropType.isRequired,
  title: PropTypes.string,
  okText: PropTypes.string,
  description: PropTypes.node,
  folderIds: PropTypes.arrayOf(PropTypes.number),
  lockedFolderIds: PropTypes.arrayOf(PropTypes.number),
  chosenLabel: PropTypes.func,
  noneChosenText: PropTypes.string,
};

SelectFoldersDialog.defaultProps = {
  title: "Manage Folders",
  okText: "Save",
  description: null,
  folderIds: [],
  lockedFolderIds: [],
  chosenLabel: (count) => `In ${pluralize(count, "folder")}:`,
  noneChosenText: "Not in any folder.",
};

export default wrapDialog(SelectFoldersDialog);
