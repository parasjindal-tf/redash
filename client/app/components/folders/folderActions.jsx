import { get, includes, map } from "lodash";
import React from "react";
import Modal from "antd/lib/modal";
import SelectItemsDialog from "@/components/SelectItemsDialog";
import ListItemAddon from "@/components/groups/ListItemAddon";
import notification from "@/services/notification";
import Folder from "@/services/folder";
import { Query } from "@/services/query";
import { Dashboard } from "@/services/dashboard";
import EditFolderDialog from "./EditFolderDialog";
import SelectFoldersDialog from "./SelectFoldersDialog";
import SelectFolderDialog from "./SelectFolderDialog";

// Admin-only folder actions. Each returns a promise that resolves once the change is saved.

function showError(defaultMessage) {
  return (error) => {
    notification.error(get(error, "response.data.message", defaultMessage));
    return Promise.reject(error);
  };
}

export function createFolder(parent = null) {
  return new Promise((resolve) => {
    EditFolderDialog.showModal({ title: parent ? `New Folder in "${parent.name}"` : "New Folder" }).onClose((name) =>
      Folder.create({ name, parent_id: parent ? parent.id : null })
        .then(resolve)
        .catch(showError("Failed to create folder."))
    );
  });
}

export function renameFolder(folder) {
  return new Promise((resolve) => {
    EditFolderDialog.showModal({ title: "Rename Folder", okText: "Save", name: folder.name }).onClose((name) =>
      Folder.save({ id: folder.id, name }).then(resolve).catch(showError("Failed to rename folder."))
    );
  });
}

export function moveFolder(folder) {
  return new Promise((resolve) => {
    SelectFolderDialog.showModal({
      title: `Move "${folder.name}"`,
      noFolderTitle: "Top level",
      selectedFolderId: folder.parent_id,
      excludeFolder: folder,
    }).onClose((parentId) =>
      Folder.save({ id: folder.id, parent_id: parentId }).then(resolve).catch(showError("Failed to move folder."))
    );
  });
}

export function deleteFolder(folder) {
  return new Promise((resolve) => {
    Modal.confirm({
      title: "Delete Folder",
      content: `Are you sure you want to delete the "${folder.name}" folder? Only empty folders can be deleted.`,
      okText: "Delete",
      okType: "danger",
      onOk: () => Folder.delete(folder).then(resolve).catch(showError("Failed to delete folder.")),
      maskClosable: true,
      autoFocusButton: null,
    });
  });
}

// Opens Manage Folders for one query or dashboard and saves the folders ticked. Resolves with the new folder ids.
// itemType is "queries" or "dashboards".
export function manageItemFolders({ itemType, item }) {
  return new Promise((resolve) => {
    SelectFoldersDialog.showModal({
      description: (
        <React.Fragment>
          Tick every folder <strong>{item.name}</strong> should be in. It's the same item in each folder, not a copy.
        </React.Fragment>
      ),
      folderIds: item.folder_ids || [],
    }).onClose((folderIds) =>
      Folder.setItemFolders({ itemType, id: item.id, folderIds })
        .then((data) => resolve(data.folder_ids))
        .catch(showError("Failed to save folders."))
    );
  });
}

// Takes queries or dashboards out of this folder only; they stay in their other folders.
export function removeItemsFromFolder(folder, { queryIds = [], dashboardIds = [] }) {
  return Folder.removeItems({ id: folder.id, queryIds, dashboardIds }).catch(
    showError("Failed to remove from folder.")
  );
}

// "Add": search existing queries or dashboards and add the picked ones to `folder`. Their other folders are kept.
export function addItemsToFolder(folder, listType) {
  const isQueries = listType === "queries";
  const search = isQueries ? Query.query.bind(Query) : Dashboard.query.bind(Dashboard);
  const renderItem = (item, { isSelected }) => {
    const alreadyInFolder = includes(item.folder_ids, folder.id);
    return {
      content: (
        <div className="w-100 d-flex align-items-center">
          <div className="flex-fill">
            <div>{item.name}</div>
            <div className="text-muted">{get(item, "user.name")}</div>
          </div>
          <ListItemAddon isSelected={isSelected} alreadyInGroup={alreadyInFolder} />
        </div>
      ),
      isDisabled: alreadyInFolder,
      className: isSelected || alreadyInFolder ? "selected" : "",
    };
  };

  return new Promise((resolve) => {
    SelectItemsDialog.showModal({
      dialogTitle: `Add to "${folder.name}"`,
      inputPlaceholder: isQueries ? "Search queries..." : "Search dashboards...",
      selectedItemsTitle: isQueries ? "Queries to add" : "Dashboards to add",
      searchItems: (searchTerm) => search({ q: searchTerm || undefined, page_size: 50 }).then((data) => data.results),
      renderItem,
      renderStagedItem: (item) => ({
        content: (
          <div className="w-100 d-flex align-items-center">
            <div className="flex-fill">{item.name}</div>
            <ListItemAddon isStaged />
          </div>
        ),
      }),
    }).onClose((items) => {
      const ids = map(items, (item) => item.id);
      return Folder.addItems({
        id: folder.id,
        queryIds: isQueries ? ids : [],
        dashboardIds: isQueries ? [] : ids,
      })
        .then(resolve)
        .catch(showError("Failed to add to folder."));
    });
  });
}
