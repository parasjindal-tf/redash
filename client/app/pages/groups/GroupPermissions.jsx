import { get, includes, isEqual, map, sortBy, without } from "lodash";
import React from "react";
import Alert from "antd/lib/alert";
import Button from "antd/lib/button";
import Checkbox from "antd/lib/checkbox";

import routeWithUserSession from "@/components/ApplicationArea/routeWithUserSession";
import navigateTo from "@/components/ApplicationArea/navigateTo";

import { wrap as itemsList, ControllerType } from "@/components/items-list/ItemsList";
import { ResourceItemsSource } from "@/components/items-list/classes/ItemsSource";
import { StateStorage } from "@/components/items-list/classes/StateStorage";

import LoadingState from "@/components/items-list/components/LoadingState";
import ItemsTable, { Columns } from "@/components/items-list/components/ItemsTable";

import GroupName from "@/components/groups/GroupName";
import GROUP_PERMISSIONS from "@/components/groups/groupPermissions";
import Sidebar from "@/components/groups/DetailsPageSidebar";
import Layout from "@/components/layouts/ContentWithSidebar";
import wrapSettingsTab from "@/components/SettingsWrapper";

import notification from "@/services/notification";
import { currentUser } from "@/services/auth";
import Group from "@/services/group";
import routes from "@/services/routes";

class GroupPermissions extends React.Component {
  static propTypes = {
    controller: ControllerType.isRequired,
  };

  groupId = parseInt(this.props.controller.params.groupId, 10);

  group = null;

  // Ticks are kept here until Save, so all changes go to the server in one request.
  state = {
    selectedPermissions: [],
    isSaving: false,
  };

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
      (text, permission) => (
        <Checkbox
          checked={this.isAdminGroup() || includes(this.state.selectedPermissions, permission.name)}
          disabled={this.isAdminGroup() || !currentUser.isAdmin || this.state.isSaving}
          onChange={(event) => this.togglePermission(permission.name, event.target.checked)}
          aria-label={permission.title}
        />
      ),
      {
        width: "1%",
        className: "p-r-0",
      }
    ),
    Columns.custom(
      (text, permission) => (
        <React.Fragment>
          <div>{permission.title}</div>
          <div className="text-muted">{permission.description}</div>
        </React.Fragment>
      ),
      {
        title: "Permission",
        field: "title",
        width: null,
      }
    ),
  ];

  componentDidMount() {
    Group.get({ id: this.groupId })
      .then((group) => {
        this.group = group;
        this.setState({ selectedPermissions: group.permissions });
      })
      .catch((error) => {
        this.props.controller.handleError(error);
      });
  }

  // Admins always have every permission, so the admin group can't be changed.
  isAdminGroup = () => includes(this.group.permissions, "admin");

  hasChanges = () => !isEqual(sortBy(this.state.selectedPermissions), sortBy(this.group.permissions));

  togglePermission = (name, checked) => {
    this.setState(({ selectedPermissions }) => ({
      selectedPermissions: checked ? [...selectedPermissions, name] : without(selectedPermissions, name),
    }));
  };

  discardChanges = () => {
    this.setState({ selectedPermissions: this.group.permissions });
  };

  savePermissions = () => {
    this.setState({ isSaving: true });
    Group.save({ id: this.groupId, permissions: this.state.selectedPermissions })
      .then((group) => {
        this.group = group;
        this.setState({ selectedPermissions: group.permissions, isSaving: false });
        notification.success("Permissions saved.");
      })
      .catch((error) => {
        this.setState({ isSaving: false });
        notification.error(get(error, "response.data.message", "Failed to save group permissions."));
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
              onGroupDeleted={() => navigateTo("groups")}
            />
          </Layout.Sidebar>
          <Layout.Content>
            {(!controller.isLoaded || !this.group) && <LoadingState className="" />}
            {controller.isLoaded && this.group && (
              <React.Fragment>
                {this.isAdminGroup() && (
                  <Alert
                    className="m-b-10"
                    type="info"
                    message="Admins always have every permission, so this group can't be changed."
                  />
                )}
                <div className="table-responsive">
                  <ItemsTable items={controller.pageItems} columns={this.listColumns} showHeader={false} />
                </div>
                {currentUser.isAdmin && !this.isAdminGroup() && (
                  <div className="d-flex align-items-center m-t-10">
                    <Button
                      type="primary"
                      disabled={!this.hasChanges()}
                      loading={this.state.isSaving}
                      onClick={this.savePermissions}
                    >
                      Save
                    </Button>
                    <Button
                      className="m-l-5"
                      disabled={!this.hasChanges() || this.state.isSaving}
                      onClick={this.discardChanges}
                    >
                      Discard Changes
                    </Button>
                    {this.hasChanges() && <span className="text-muted m-l-10">You have unsaved changes.</span>}
                  </div>
                )}
              </React.Fragment>
            )}
          </Layout.Content>
        </Layout>
      </div>
    );
  }
}

const GroupPermissionsPage = wrapSettingsTab(
  "Groups.Permissions",
  null,
  itemsList(
    GroupPermissions,
    () =>
      new ResourceItemsSource({
        isPlainList: true,
        getResource() {
          // Keep the list in the order it's defined in (the sorter needs a field to sort by).
          return () => Promise.resolve(map(GROUP_PERMISSIONS, (permission, position) => ({ ...permission, position })));
        },
      }),
    () => new StateStorage({ orderByField: "position", itemsPerPage: GROUP_PERMISSIONS.length })
  )
);

routes.register(
  "Groups.Permissions",
  routeWithUserSession({
    path: "/groups/:groupId/permissions",
    title: "Group Permissions",
    render: (pageProps) => <GroupPermissionsPage {...pageProps} currentPage="permissions" />,
  })
);
