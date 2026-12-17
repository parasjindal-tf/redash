import { trim } from "lodash";
import React, { useState } from "react";
import PropTypes from "prop-types";
import Modal from "antd/lib/modal";
import Input from "antd/lib/input";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";

function EditFolderDialog({ dialog, title, okText, name }) {
  const [value, setValue] = useState(name);
  const isValid = trim(value) !== "";

  function save() {
    if (isValid) {
      dialog.close(trim(value));
    }
  }

  return (
    <Modal
      {...dialog.props}
      title={title}
      okText={okText}
      okButtonProps={{ ...dialog.props.okButtonProps, disabled: !isValid || dialog.props.okButtonProps.disabled }}
      onOk={save}
    >
      <Input
        defaultValue={name}
        onChange={(event) => setValue(event.target.value)}
        onPressEnter={save}
        placeholder="Folder Name"
        aria-label="Folder name"
        autoFocus
      />
    </Modal>
  );
}

EditFolderDialog.propTypes = {
  dialog: DialogPropType.isRequired,
  title: PropTypes.string,
  okText: PropTypes.string,
  name: PropTypes.string,
};

EditFolderDialog.defaultProps = {
  title: "New Folder",
  okText: "Create",
  name: "",
};

export default wrapDialog(EditFolderDialog);
