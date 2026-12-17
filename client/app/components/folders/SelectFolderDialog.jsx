import { filter, startsWith } from "lodash";
import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import Modal from "antd/lib/modal";
import Tree from "antd/lib/tree";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";
import LoadingState from "@/components/items-list/components/LoadingState";
import Folder, { buildFolderTree } from "@/services/folder";

const NO_FOLDER_KEY = "none";

// Lets an admin pick a destination folder. Closes with the folder id, or null for "No folder".
function SelectFolderDialog({ dialog, title, okText, noFolderTitle, selectedFolderId, excludeFolder }) {
  const [folders, setFolders] = useState(null);
  const [selectedKey, setSelectedKey] = useState(selectedFolderId ? String(selectedFolderId) : NO_FOLDER_KEY);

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

  const treeData = useMemo(
    () => [{ key: NO_FOLDER_KEY, title: <em>{noFolderTitle}</em>, children: buildFolderTree(folders || []) }],
    [folders, noFolderTitle]
  );

  function save() {
    dialog.close(selectedKey === NO_FOLDER_KEY ? null : parseInt(selectedKey, 10));
  }

  return (
    <Modal {...dialog.props} title={title} okText={okText} onOk={save}>
      {folders === null ? (
        <LoadingState className="" />
      ) : (
        <Tree
          blockNode
          defaultExpandAll
          treeData={treeData}
          selectedKeys={[selectedKey]}
          onSelect={(keys) => keys.length > 0 && setSelectedKey(keys[0])}
        />
      )}
    </Modal>
  );
}

SelectFolderDialog.propTypes = {
  dialog: DialogPropType.isRequired,
  title: PropTypes.string,
  okText: PropTypes.string,
  noFolderTitle: PropTypes.string,
  selectedFolderId: PropTypes.number,
  excludeFolder: PropTypes.shape({ path: PropTypes.string }),
};

SelectFolderDialog.defaultProps = {
  title: "Move to Folder",
  okText: "Move",
  noFolderTitle: "No folder",
  selectedFolderId: null,
  excludeFolder: null,
};

export default wrapDialog(SelectFolderDialog);
