import { filter, find, includes, map, sortBy, toLower, trim } from "lodash";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import Button from "antd/lib/button";
import Dropdown from "antd/lib/dropdown";
import Input from "antd/lib/input";
import Menu from "antd/lib/menu";
import Radio from "antd/lib/radio";
import AppstoreOutlinedIcon from "@ant-design/icons/AppstoreOutlined";
import DownOutlinedIcon from "@ant-design/icons/DownOutlined";
import UnorderedListOutlinedIcon from "@ant-design/icons/UnorderedListOutlined";

import routeWithUserSession from "@/components/ApplicationArea/routeWithUserSession";
import navigateTo from "@/components/ApplicationArea/navigateTo";
import BigMessage from "@/components/BigMessage";
import Link from "@/components/Link";
import PageHeader from "@/components/PageHeader";
import LoadingState from "@/components/items-list/components/LoadingState";
import FolderBreadcrumb from "@/components/folders/FolderBreadcrumb";
import { useCurrentFolder } from "@/components/folders/CurrentFolderContext";
import useFolders from "@/components/folders/useFolders";
import { addItemsToFolder, createFolder } from "@/components/folders/folderActions";
import localOptions from "@/lib/localOptions";

import { currentUser } from "@/services/auth";
import { Dashboard } from "@/services/dashboard";
import { getChildFolders, sharedUrlForDashboard, sharedUrlForQuery, urlForFolder } from "@/services/folder";
import { Query } from "@/services/query";
import routes from "@/services/routes";

import FolderEntryActions from "./components/FolderEntryActions";
import FolderGrid from "./components/FolderGrid";
import FolderTable from "./components/FolderTable";

import "./FoldersPage.less";

const VIEW_MODE_OPTION = "folders.viewMode";

// The list endpoints cap page_size at 250; folders hold far fewer items than that in practice.
const MAX_ITEMS = 250;

const NO_ITEMS = { count: 0, results: [] };

function pluralize(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function loadFolderItems(folderId) {
  const params = { folder: folderId, page_size: MAX_ITEMS, order: "name" };
  return Promise.all([
    currentUser.hasPermission("list_dashboards") ? Dashboard.query(params).catch(() => NO_ITEMS) : NO_ITEMS,
    currentUser.hasPermission("view_query") ? Query.query(params).catch(() => NO_ITEMS) : NO_ITEMS,
  ]).then(([dashboards, queries]) => ({ dashboards, queries }));
}

function folderEntries(folders, parentId) {
  return map(getChildFolders(folders, parentId), (folder) => {
    const subFolderCount = getChildFolders(folders, folder.id).length;
    return {
      key: `folder-${folder.id}`,
      type: "folder",
      name: folder.name,
      url: urlForFolder(folder),
      description: subFolderCount > 0 ? pluralize(subFolderCount, "folder") : "Folder",
      updatedAt: folder.updated_at,
      folder,
    };
  });
}

function itemEntries(items) {
  const dashboards = map(items.dashboards.results, (dashboard) => ({
    key: `dashboard-${dashboard.id}`,
    type: "dashboard",
    name: dashboard.name,
    // Everyone, admins included, opens items from Folders with the share URLs.
    url: sharedUrlForDashboard(dashboard),
    description: "Dashboard",
    owner: dashboard.user.name,
    updatedAt: dashboard.updated_at,
    item: dashboard,
  }));
  const queries = map(items.queries.results, (query) => ({
    key: `query-${query.id}`,
    type: "query",
    name: query.name,
    url: sharedUrlForQuery(query),
    description: "Query",
    owner: query.user.name,
    updatedAt: query.updated_at,
    item: query,
  }));
  return sortBy([...dashboards, ...queries], (entry) => toLower(entry.name));
}

function EmptyFolderMessage({ folder, searchTerm }) {
  if (searchTerm) {
    return <BigMessage icon="fa-search" message={`Nothing here matches "${searchTerm}".`} />;
  }
  if (!folder) {
    return (
      <BigMessage icon="fa-folder-open-o" message="There are no folders yet.">
        {currentUser.isAdmin && (
          <div className="m-t-5">
            Use <strong>New Folder</strong> to create the first one.
          </div>
        )}
      </BigMessage>
    );
  }
  return (
    <BigMessage icon="fa-folder-open-o" message="This folder is empty.">
      {currentUser.isAdmin && (
        <div className="m-t-5">
          Use <strong>Add</strong> to put dashboards or queries here, or <strong>New Folder</strong> for a sub-folder.
        </div>
      )}
    </BigMessage>
  );
}

EmptyFolderMessage.propTypes = {
  folder: PropTypes.object, // eslint-disable-line react/forbid-prop-types
  searchTerm: PropTypes.string.isRequired,
};

EmptyFolderMessage.defaultProps = {
  folder: null,
};

function FoldersPage({ folderId: folderIdParam }) {
  const folderId = folderIdParam ? parseInt(folderIdParam, 10) : null;
  const [folders, reloadFolders] = useFolders();
  const currentFolder = folderId ? find(folders, { id: folderId }) : null;

  const [items, setItems] = useState(folderId ? null : { dashboards: NO_ITEMS, queries: NO_ITEMS });
  const [viewMode, setViewMode] = useState(() => localOptions.get(VIEW_MODE_OPTION, "grid"));
  const [searchTerm, setSearchTerm] = useState("");

  // Remember the folder, so dashboards and queries opened from here only need the quick folder check.
  const { setFolderId } = useCurrentFolder();
  useEffect(() => {
    if (folderId) {
      setFolderId(folderId);
    }
  }, [folderId, setFolderId]);

  const isMountedRef = useRef(true);
  useEffect(
    () => () => {
      isMountedRef.current = false;
    },
    []
  );

  const reloadItems = useCallback(() => {
    if (!folderId) {
      // The top level only lists folders.
      setItems({ dashboards: NO_ITEMS, queries: NO_ITEMS });
      return Promise.resolve();
    }
    return loadFolderItems(folderId).then((data) => {
      if (isMountedRef.current) {
        setItems(data);
      }
    });
  }, [folderId]);

  useEffect(() => {
    reloadItems();
  }, [reloadItems]);

  useEffect(() => {
    if (currentFolder) {
      document.title = currentFolder.name;
    }
  }, [currentFolder]);

  const reload = useCallback(() => Promise.all([reloadFolders(), reloadItems()]), [reloadFolders, reloadItems]);

  const changeViewMode = (mode) => {
    setViewMode(mode);
    localOptions.set(VIEW_MODE_OPTION, mode);
  };

  const search = toLower(trim(searchTerm));
  const entries = useMemo(() => {
    if (folders === null || items === null) {
      return null;
    }
    // Sub-folders first, then dashboards and queries, like a file manager.
    const all = [...folderEntries(folders, folderId), ...itemEntries(items)];
    return search ? filter(all, (entry) => includes(toLower(entry.name), search)) : all;
  }, [folders, items, folderId, search]);

  const isLoaded = entries !== null;
  const isNotFound = isLoaded && folderId && !currentFolder;
  const isTruncated =
    items !== null &&
    (items.dashboards.count > items.dashboards.results.length || items.queries.count > items.queries.results.length);
  const renderActions = currentUser.isAdmin
    ? (entry) => <FolderEntryActions entry={entry} currentFolder={currentFolder} onChange={reload} />
    : null;

  return (
    <div className="page-folders">
      <div className="container">
        <PageHeader
          title={currentFolder ? currentFolder.name : "Folders"}
          actions={
            currentUser.isAdmin && !isNotFound ? (
              <Button block type="primary" onClick={() => createFolder(currentFolder).then(reload)}>
                <i className="fa fa-plus m-r-5" aria-hidden="true" />
                New Folder
              </Button>
            ) : null
          }
        />

        {isNotFound ? (
          <BigMessage icon="fa-folder-o" message="This folder doesn't exist, or you don't have access to it.">
            <div className="m-t-5">
              <Link href="folders">Back to Folders</Link>
            </div>
          </BigMessage>
        ) : (
          <React.Fragment>
            <div className="folders-toolbar bg-white tiled">
              <FolderBreadcrumb className="folders-toolbar-path" folder={currentFolder} />
              <div className="folders-toolbar-actions">
                <Input.Search
                  className="folders-toolbar-search"
                  placeholder={currentFolder ? "Search this folder..." : "Search folders..."}
                  aria-label="Search"
                  allowClear
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                />
                <Radio.Group
                  value={viewMode}
                  onChange={(event) => changeViewMode(event.target.value)}
                  buttonStyle="solid"
                >
                  <Radio.Button value="grid" aria-label="Icon view" title="Icon view">
                    <AppstoreOutlinedIcon aria-hidden="true" />
                  </Radio.Button>
                  <Radio.Button value="list" aria-label="List view" title="List view">
                    <UnorderedListOutlinedIcon aria-hidden="true" />
                  </Radio.Button>
                </Radio.Group>
                {currentUser.isAdmin && currentFolder && (
                  <Dropdown
                    trigger={["click"]}
                    overlay={
                      <Menu onClick={({ key }) => addItemsToFolder(currentFolder, key).then(reload)}>
                        {currentUser.hasPermission("list_dashboards") && (
                          <Menu.Item key="dashboards">Dashboards...</Menu.Item>
                        )}
                        {currentUser.hasPermission("view_query") && <Menu.Item key="queries">Queries...</Menu.Item>}
                      </Menu>
                    }
                  >
                    <Button>
                      <i className="fa fa-plus m-r-5" aria-hidden="true" />
                      Add <DownOutlinedIcon />
                    </Button>
                  </Dropdown>
                )}
              </div>
            </div>

            {!isLoaded && <LoadingState />}
            {isLoaded && entries.length === 0 && (
              <EmptyFolderMessage folder={currentFolder} searchTerm={trim(searchTerm)} />
            )}
            {isLoaded &&
              entries.length > 0 &&
              (viewMode === "list" ? (
                <FolderTable entries={entries} renderActions={renderActions} />
              ) : (
                <FolderGrid entries={entries} renderActions={renderActions} />
              ))}
            {isLoaded && isTruncated && (
              <div className="text-muted m-t-10">
                Showing the first {MAX_ITEMS} dashboards and {MAX_ITEMS} queries in this folder.
              </div>
            )}
          </React.Fragment>
        )}
      </div>
    </div>
  );
}

FoldersPage.propTypes = {
  folderId: PropTypes.string,
};

FoldersPage.defaultProps = {
  folderId: null,
};

// Non-admins browse only through Folders: pages they don't use show the top-level Folders page instead,
// and the URL is switched to /folders without reloading (so the Back button doesn't bounce them back here).
function FoldersHome() {
  useEffect(() => {
    document.title = "Folders";
    navigateTo("folders", true);
  }, []);
  return <FoldersPage />;
}

// Wraps a route's `render` so that only admins get the page; everyone else gets the Folders page.
export function renderForAdminsOrFolders(render) {
  return (pageProps) => (currentUser.isAdmin ? render(pageProps) : <FoldersHome />);
}

routes.register(
  "Folders.List",
  routeWithUserSession({
    path: "/folders",
    title: "Folders",
    render: (pageProps) => <FoldersPage {...pageProps} />,
  })
);
routes.register(
  "Folders.View",
  routeWithUserSession({
    path: "/folders/:folderId([^-]+)(-.*)?",
    title: "Folders",
    render: (pageProps) => <FoldersPage {...pageProps} />,
  })
);
