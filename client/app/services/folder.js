import { filter, map, sortBy, toLower } from "lodash";
import { axios } from "@/services/axios";

export const urlForFolder = ({ id, slug }) => `folders/${id}-${slug}`;

// "Finance › Reports". `ancestors` only holds folders the user can open.
export const folderPath = (folder) => [...map(folder.ancestors, (ancestor) => ancestor.name), folder.name].join(" › ");

// Sub-folders of `parentId` (null for the top level), sorted by name. `display_parent_id` points to the
// nearest folder the user can open, so sub-folders of hidden folders show up at the top level.
export function getChildFolders(folders, parentId = null) {
  return sortBy(
    filter(folders, (folder) => (folder.display_parent_id || null) === parentId),
    (folder) => toLower(folder.name)
  );
}

// Builds antd Tree data from the flat folder list.
export function buildFolderTree(folders, renderNode = (folder) => ({ title: folder.name }), parentId = null) {
  return map(getChildFolders(folders, parentId), (folder) => ({
    key: String(folder.id),
    folder,
    ...renderNode(folder),
    children: buildFolderTree(folders, renderNode, folder.id),
  }));
}

const Folder = {
  query: () => axios.get("api/folders"),
  get: ({ id }) => axios.get(`api/folders/${id}`),
  create: (data) => axios.post("api/folders", data),
  save: (data) => axios.post(`api/folders/${data.id}`, data),
  delete: ({ id }) => axios.delete(`api/folders/${id}`),
  // Adds queries and dashboards to a folder; they stay in their other folders.
  addItems: ({ id, queryIds = [], dashboardIds = [] }) =>
    axios.post(`api/folders/${id}/items`, { query_ids: queryIds, dashboard_ids: dashboardIds }),
  // Removes queries and dashboards from this folder only.
  removeItems: ({ id, queryIds = [], dashboardIds = [] }) =>
    axios.delete(`api/folders/${id}/items`, { data: { query_ids: queryIds, dashboard_ids: dashboardIds } }),
  // Puts a query or dashboard in exactly these folders. itemType is "queries" or "dashboards".
  setItemFolders: ({ itemType, id, folderIds }) =>
    axios.post(`api/${itemType}/${id}/folders`, { folder_ids: folderIds }),
};

export default Folder;
