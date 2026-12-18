import React from "react";
import PropTypes from "prop-types";
import cx from "classnames";
import CodeOutlinedIcon from "@ant-design/icons/CodeOutlined";
import DashboardOutlinedIcon from "@ant-design/icons/DashboardOutlined";
import FolderFilledIcon from "@ant-design/icons/FolderFilled";

export const ENTRY_TYPES = {
  folder: { title: "Folder", Icon: FolderFilledIcon },
  dashboard: { title: "Dashboard", Icon: DashboardOutlinedIcon },
  query: { title: "Query", Icon: CodeOutlinedIcon },
};

export default function FolderEntryIcon({ type, className }) {
  const { Icon } = ENTRY_TYPES[type];
  return <Icon className={cx("folder-entry-icon", `folder-entry-icon-${type}`, className)} aria-hidden="true" />;
}

FolderEntryIcon.propTypes = {
  type: PropTypes.oneOf(["folder", "dashboard", "query"]).isRequired,
  className: PropTypes.string,
};

FolderEntryIcon.defaultProps = {
  className: null,
};
