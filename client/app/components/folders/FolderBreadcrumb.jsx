import { map } from "lodash";
import React from "react";
import PropTypes from "prop-types";
import Breadcrumb from "antd/lib/breadcrumb";
import Link from "@/components/Link";
import { urlForFolder } from "@/services/folder";

// `ancestors` only holds folders the user can open, so hidden parents never show up here.
export default function FolderBreadcrumb({ folder, listType, className }) {
  return (
    <Breadcrumb className={className}>
      <Breadcrumb.Item>
        <Link href={listType}>{listType === "queries" ? "All Queries" : "All Dashboards"}</Link>
      </Breadcrumb.Item>
      {map(folder.ancestors, (ancestor) => (
        <Breadcrumb.Item key={ancestor.id}>
          <Link href={urlForFolder(ancestor, listType)}>{ancestor.name}</Link>
        </Breadcrumb.Item>
      ))}
      <Breadcrumb.Item>{folder.name}</Breadcrumb.Item>
    </Breadcrumb>
  );
}

FolderBreadcrumb.propTypes = {
  folder: PropTypes.shape({
    name: PropTypes.string.isRequired,
    ancestors: PropTypes.arrayOf(PropTypes.object),
  }).isRequired,
  listType: PropTypes.oneOf(["queries", "dashboards"]).isRequired,
  className: PropTypes.string,
};

FolderBreadcrumb.defaultProps = {
  className: null,
};
