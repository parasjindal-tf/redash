import { get, map } from "lodash";
import React from "react";
import Modal from "antd/lib/modal";
import SelectItemsDialog from "@/components/SelectItemsDialog";
import ListItemAddon from "@/components/groups/ListItemAddon";
import notification from "@/services/notification";
import Folder from "@/services/folder";
import { Query } from "@/services/query";
import { Dashboard } from "@/services/dashboard";
import EditFolderDialog from "./EditFolderDialog";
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

// Opens the folder picker and moves the given items. Resolves with the destination folder id (null for none).
export function moveItemsToFolder({ queryIds = [], dashboardIds = [], currentFolderId = null, itemName = null }) {
  return new Promise((resolve) => {
    SelectFolderDialog.showModal({ selectedFolderId: currentFolderId, itemName }).onClose((folderId) =>
      Folder.moveItems({ folder_id: folderId, query_ids: queryIds, dashboard_ids: dashboardIds })
        .then(() => resolve(folderId))
        .catch(showError("Failed to move to folder."))
    );
  });
}

export function removeItemsFromFolder({ queryIds = [], dashboardIds = [] }) {
  return Folder.moveItems({ folder_id: null, query_ids: queryIds, dashboard_ids: dashboardIds }).catch(
    showError("Failed to remove from folder.")
  );
}

// "Add to this folder": search existing queries or dashboards and move the picked ones into `folder`.
export function addItemsToFolder(folder, listType) {
  const isQueries = listType === "queries";
  const search = isQueries ? Query.query.bind(Query) : Dashboard.query.bind(Dashboard);
  const renderItem = (item, { isSelected }) => {
    const alreadyInFolder = item.folder_id === folder.id;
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
      selectedItemsTitle: isQueries ? "Queries to move" : "Dashboards to move",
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
      return Folder.moveItems({
        folder_id: folder.id,
        query_ids: isQueries ? ids : [],
        dashboard_ids: isQueries ? [] : ids,
      })
        .then(resolve)
        .catch(showError("Failed to add to folder."));
    });
  });
}
