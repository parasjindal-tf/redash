import { filter, map, sortBy, toLower } from "lodash";
import { axios } from "@/services/axios";

// listType is "queries" or "dashboards": folders are browsed from both list pages.
export const urlForFolder = ({ id, slug }, listType) => `${listType}/folders/${id}-${slug}`;

// Builds antd Tree data from the flat folder list. `display_parent_id` points to the nearest
// folder the user can open, so sub-folders of hidden folders show up at the top level.
export function buildFolderTree(folders, renderTitle = (folder) => folder.name, parentId = null) {
  const children = sortBy(
    filter(folders, (folder) => (folder.display_parent_id || null) === parentId),
    (folder) => toLower(folder.name)
  );
  return map(children, (folder) => ({
    key: String(folder.id),
    title: renderTitle(folder),
    folder,
    children: buildFolderTree(folders, renderTitle, folder.id),
  }));
}

const Folder = {
  query: () => axios.get("api/folders"),
  get: ({ id }) => axios.get(`api/folders/${id}`),
  create: (data) => axios.post("api/folders", data),
  save: (data) => axios.post(`api/folders/${data.id}`, data),
  delete: ({ id }) => axios.delete(`api/folders/${id}`),
  // folder_id null takes the items out of any folder.
  moveItems: (data) => axios.post("api/folders/items", data),
};

export default Folder;
