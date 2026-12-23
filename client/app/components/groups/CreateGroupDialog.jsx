import { includes, map, without } from "lodash";
import React from "react";
import Modal from "antd/lib/modal";
import Input from "antd/lib/input";
import Checkbox from "antd/lib/checkbox";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";
import GROUP_PERMISSIONS from "./groupPermissions";

import "./CreateGroupDialog.less";

class CreateGroupDialog extends React.Component {
  static propTypes = {
    dialog: DialogPropType.isRequired,
  };

  state = {
    name: "",
    // Every permission starts ticked; the admin unticks what the group shouldn't have.
    permissions: map(GROUP_PERMISSIONS, "name"),
  };

  save = () => {
    this.props.dialog.close({
      name: this.state.name,
      permissions: this.state.permissions,
    });
  };

  togglePermission = (name, checked) => {
    this.setState(({ permissions }) => ({
      permissions: checked ? [...permissions, name] : without(permissions, name),
    }));
  };

  render() {
    const { dialog } = this.props;
    return (
      <Modal {...dialog.props} title="Create a New Group" okText="Create" onOk={() => this.save()}>
        <Input
          className="form-control"
          defaultValue={this.state.name}
          onChange={(event) => this.setState({ name: event.target.value })}
          onPressEnter={() => this.save()}
          placeholder="Group Name"
          aria-label="Group name"
          autoFocus
        />
        <div className="m-t-15 m-b-5">
          <strong>Permissions</strong>
        </div>
        <div className="create-group-permissions">
          {map(GROUP_PERMISSIONS, (permission) => (
            <Checkbox
              key={permission.name}
              className="create-group-permission"
              checked={includes(this.state.permissions, permission.name)}
              onChange={(event) => this.togglePermission(permission.name, event.target.checked)}
            >
              <span>{permission.title}</span>
              <div className="text-muted">{permission.description}</div>
            </Checkbox>
          ))}
        </div>
      </Modal>
    );
  }
}

export default wrapDialog(CreateGroupDialog);
