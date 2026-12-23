import { map } from "lodash";
import React from "react";
import PropTypes from "prop-types";
import Breadcrumb from "antd/lib/breadcrumb";
import FolderOutlinedIcon from "@ant-design/icons/FolderOutlined";
import Link from "@/components/Link";
import { urlForFolder } from "@/services/folder";

// "Folders › Finance › Reports". `ancestors` only holds folders the user can open, so hidden parents never
// show up here. Pass `linkCurrent` when the breadcrumb sits on an item page and the folder itself should link.
export default function FolderBreadcrumb({ folder, linkCurrent, className }) {
  return (
    <Breadcrumb className={className}>
      <Breadcrumb.Item>
        {folder ? (
          <Link href="folders">
            <FolderOutlinedIcon className="m-r-5" aria-hidden="true" />
            Folders
          </Link>
        ) : (
          <span>
            <FolderOutlinedIcon className="m-r-5" aria-hidden="true" />
            Folders
          </span>
        )}
      </Breadcrumb.Item>
      {folder &&
        map(folder.ancestors, (ancestor) => (
          <Breadcrumb.Item key={ancestor.id}>
            <Link href={urlForFolder(ancestor)}>{ancestor.name}</Link>
          </Breadcrumb.Item>
        ))}
      {folder && (
        <Breadcrumb.Item>
          {linkCurrent ? <Link href={urlForFolder(folder)}>{folder.name}</Link> : folder.name}
        </Breadcrumb.Item>
      )}
    </Breadcrumb>
  );
}

FolderBreadcrumb.propTypes = {
  folder: PropTypes.shape({
    name: PropTypes.string.isRequired,
    ancestors: PropTypes.arrayOf(PropTypes.object),
  }),
  linkCurrent: PropTypes.bool,
  className: PropTypes.string,
};

FolderBreadcrumb.defaultProps = {
  folder: null,
  linkCurrent: false,
  className: null,
};
