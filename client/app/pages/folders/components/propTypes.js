import PropTypes from "prop-types";

// One row/tile on the Folders page: a sub-folder, dashboard or query.
export const EntryType = PropTypes.shape({
  key: PropTypes.string.isRequired,
  type: PropTypes.oneOf(["folder", "dashboard", "query"]).isRequired,
  name: PropTypes.string.isRequired,
  url: PropTypes.string.isRequired,
  description: PropTypes.string,
  owner: PropTypes.string,
  updatedAt: PropTypes.string,
});
