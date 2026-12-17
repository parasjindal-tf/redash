import { map } from "lodash";
import React from "react";
import PropTypes from "prop-types";
import Link from "@/components/Link";
import FolderEntryIcon from "./FolderEntryIcon";
import { EntryType } from "./propTypes";

// File-manager style icon view.
export default function FolderGrid({ entries, renderActions }) {
  return (
    <div className="folder-grid" role="list">
      {map(entries, (entry) => (
        <div key={entry.key} className="folder-grid-entry" role="listitem">
          <Link href={entry.url} className="folder-grid-entry-link" title={entry.name}>
            <FolderEntryIcon type={entry.type} className="folder-grid-entry-icon" />
            <span className="folder-grid-entry-name">{entry.name}</span>
            <span className="folder-grid-entry-meta">{entry.description}</span>
          </Link>
          {renderActions && <div className="folder-grid-entry-actions">{renderActions(entry)}</div>}
        </div>
      ))}
    </div>
  );
}

FolderGrid.propTypes = {
  entries: PropTypes.arrayOf(EntryType).isRequired,
  renderActions: PropTypes.func,
};

FolderGrid.defaultProps = {
  renderActions: null,
};
