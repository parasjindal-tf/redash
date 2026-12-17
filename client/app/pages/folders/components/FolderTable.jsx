import { toLower } from "lodash";
import React from "react";
import PropTypes from "prop-types";
import Table from "antd/lib/table";
import Link from "@/components/Link";
import TimeAgo from "@/components/TimeAgo";
import FolderEntryIcon, { ENTRY_TYPES } from "./FolderEntryIcon";
import { EntryType } from "./propTypes";

const TYPE_ORDER = { folder: 0, dashboard: 1, query: 2 };

// File-manager style details view. Rows keep the page's order (folders first) until a column is sorted.
export default function FolderTable({ entries, renderActions }) {
  const columns = [
    {
      title: "Name",
      key: "name",
      sorter: (a, b) => toLower(a.name).localeCompare(toLower(b.name)),
      render: (entry) => (
        <Link href={entry.url} className="folder-table-name">
          <FolderEntryIcon type={entry.type} className="m-r-10" />
          {entry.name}
        </Link>
      ),
    },
    {
      title: "Type",
      key: "type",
      width: "1%",
      className: "text-nowrap",
      sorter: (a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type],
      render: (entry) => ENTRY_TYPES[entry.type].title,
    },
    {
      title: "Created By",
      key: "owner",
      width: "1%",
      className: "text-nowrap",
      render: (entry) => entry.owner,
    },
    {
      title: "Updated",
      key: "updatedAt",
      width: "1%",
      className: "text-nowrap",
      sorter: (a, b) => new Date(a.updatedAt) - new Date(b.updatedAt),
      render: (entry) => <TimeAgo date={entry.updatedAt} />,
    },
  ];

  if (renderActions) {
    columns.push({ key: "actions", width: "1%", render: (entry) => renderActions(entry) });
  }

  return (
    <div className="bg-white tiled table-responsive">
      <Table className="folder-table" rowKey="key" columns={columns} dataSource={entries} pagination={false} />
    </div>
  );
}

FolderTable.propTypes = {
  entries: PropTypes.arrayOf(EntryType).isRequired,
  renderActions: PropTypes.func,
};

FolderTable.defaultProps = {
  renderActions: null,
};
