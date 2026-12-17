import { filter, map, includes, toLower } from "lodash";
import React from "react";
import Button from "antd/lib/button";

import routeWithUserSession from "@/components/ApplicationArea/routeWithUserSession";
import navigateTo from "@/components/ApplicationArea/navigateTo";
import Paginator from "@/components/Paginator";

import { wrap as itemsList, ControllerType } from "@/components/items-list/ItemsList";
import { ResourceItemsSource } from "@/components/items-list/classes/ItemsSource";
import { StateStorage } from "@/components/items-list/classes/StateStorage";

import LoadingState from "@/components/items-list/components/LoadingState";
import ItemsTable, { Columns } from "@/components/items-list/components/ItemsTable";
import SelectItemsDialog from "@/components/SelectItemsDialog";

import GroupName from "@/components/groups/GroupName";
import ListItemAddon from "@/components/groups/ListItemAddon";
import Sidebar from "@/components/groups/DetailsPageSidebar";
import Layout from "@/components/layouts/ContentWithSidebar";
import wrapSettingsTab from "@/components/SettingsWrapper";

import notification from "@/services/notification";
import { currentUser } from "@/services/auth";
import Group from "@/services/group";
import Folder from "@/services/folder";
import routes from "@/services/routes";

// "Finance › Reports › Payroll"
function folderPath(folder) {
  return [...map(folder.ancestors, "name"), folder.name].join(" › ");
}

class GroupFolders extends React.Component {
  static propTypes = {
    controller: ControllerType.isRequired,
  };

  groupId = parseInt(this.props.controller.params.groupId, 10);

  group = null;

  sidebarMenu = [
    {
      key: "users",
      href: `groups/${this.groupId}`,
      title: "Members",
    },
    {
      key: "datasources",
      href: `groups/${this.groupId}/data_sources`,
      title: "Data Sources",
      isAvailable: () => currentUser.isAdmin,
    },
    {
      key: "folders",
      href: `groups/${this.groupId}/folders`,
      title: "Folders",
      isAvailable: () => currentUser.isAdmin,
    },
    {
      key: "permissions",
      href: `groups/${this.groupId}/permissions`,
      title: "Permissions",
      isAvailable: () => currentUser.isAdmin,
    },
  ];

  listColumns = [
    Columns.custom(
      (text, folder) => (
        <span>
          <i className="fa fa-folder-o m-r-5" aria-hidden="true" />
          {folderPath(folder)}
        </span>
      ),
      {
        title: "Name",
        field: "name",
        width: null,
      }
    ),
    Columns.custom(
      (text, folder) => (
        <Button className="w-100" type="danger" onClick={() => this.removeGroupFolder(folder)}>
          Remove
        </Button>
      ),
      {
        width: "1%",
        isAvailable: () => currentUser.isAdmin,
      }
    ),
  ];

  componentDidMount() {
    Group.get({ id: this.groupId })
      .then((group) => {
        this.group = group;
        this.forceUpdate();
      })
      .catch((error) => {
        this.props.controller.handleError(error);
      });
  }

  removeGroupFolder = (folder) => {
    Group.removeFolder({ id: this.groupId, folderId: folder.id })
      .then(() => {
        this.props.controller.updatePagination({ page: 1 });
        this.props.controller.update();
      })
      .catch(() => {
        notification.error("Failed to remove folder from group.");
      });
  };

  addFolders = () => {
    const allFolders = Folder.query();
    const alreadyAddedFolders = map(this.props.controller.allItems, (folder) => folder.id);
    SelectItemsDialog.showModal({
      dialogTitle: "Add Folders",
      inputPlaceholder: "Search folders...",
      selectedItemsTitle: "New Folders",
      searchItems: (searchTerm) => {
        searchTerm = toLower(searchTerm);
        return allFolders.then((items) => filter(items, (folder) => includes(toLower(folderPath(folder)), searchTerm)));
      },
      renderItem: (item, { isSelected }) => {
        const alreadyInGroup = includes(alreadyAddedFolders, item.id);
        return {
          content: (
            <div className="w-100 d-flex align-items-center">
              <div className="flex-fill">{folderPath(item)}</div>
              <ListItemAddon isSelected={isSelected} alreadyInGroup={alreadyInGroup} />
            </div>
          ),
          isDisabled: alreadyInGroup,
          className: isSelected || alreadyInGroup ? "selected" : "",
        };
      },
      renderStagedItem: (item, { isSelected }) => ({
        content: (
          <div className="w-100 d-flex align-items-center">
            <div className="flex-fill">{folderPath(item)}</div>
            <ListItemAddon isSelected={isSelected} isStaged />
          </div>
        ),
      }),
    }).onClose((items) => {
      const promises = map(items, (folder) => Group.addFolder({ id: this.groupId }, { folder_id: folder.id }));
      return Promise.all(promises).then(() => this.props.controller.update());
    });
  };

  render() {
    const { controller } = this.props;
    return (
      <div data-test="Group">
        <GroupName className="d-block m-t-0 m-b-15" group={this.group} onChange={() => this.forceUpdate()} />
        <Layout>
          <Layout.Sidebar>
            <Sidebar
              controller={controller}
              group={this.group}
              items={this.sidebarMenu}
              canAddFolders={currentUser.isAdmin}
              onAddFoldersClick={this.addFolders}
              onGroupDeleted={() => navigateTo("groups")}
            />
          </Layout.Sidebar>
          <Layout.Content>
            {!controller.isLoaded && <LoadingState className="" />}
            {controller.isLoaded && controller.isEmpty && (
              <div className="text-center">
                <p>This group can't open any folders yet.</p>
                {currentUser.isAdmin && (
                  <Button type="primary" onClick={this.addFolders}>
                    <i className="fa fa-plus m-r-5" aria-hidden="true" />
                    Add Folders
                  </Button>
                )}
              </div>
            )}
            {controller.isLoaded && !controller.isEmpty && (
              <div className="table-responsive">
                <ItemsTable
                  items={controller.pageItems}
                  columns={this.listColumns}
                  showHeader={false}
                  context={this.actions}
                  orderByField={controller.orderByField}
                  orderByReverse={controller.orderByReverse}
                  toggleSorting={controller.toggleSorting}
                />
                <Paginator
                  showPageSizeSelect
                  totalCount={controller.totalItemsCount}
                  pageSize={controller.itemsPerPage}
                  onPageSizeChange={(itemsPerPage) => controller.updatePagination({ itemsPerPage })}
                  page={controller.page}
                  onChange={(page) => controller.updatePagination({ page })}
                />
              </div>
            )}
          </Layout.Content>
        </Layout>
      </div>
    );
  }
}

const GroupFoldersPage = wrapSettingsTab(
  "Groups.Folders",
  null,
  itemsList(
    GroupFolders,
    () =>
      new ResourceItemsSource({
        isPlainList: true,
        getRequest(unused, { params: { groupId } }) {
          return { id: groupId };
        },
        getResource() {
          return Group.folders.bind(Group);
        },
      }),
    () => new StateStorage({ orderByField: "name" })
  )
);

routes.register(
  "Groups.Folders",
  routeWithUserSession({
    path: "/groups/:groupId/folders",
    title: "Group Folders",
    render: (pageProps) => <GroupFoldersPage {...pageProps} currentPage="folders" />,
  })
);
