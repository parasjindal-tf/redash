import React, { useContext, useMemo, useState } from "react";
import PropTypes from "prop-types";

// The folder the user last opened on the Folders page. Dashboard and query pages send it when they load, so
// the server only has to check that the item is in that folder. Kept in memory only: a reload or a new tab
// starts empty, and the server then runs its full folder check.
export const CurrentFolderContext = React.createContext({ folderId: null, setFolderId: () => {} });

export function CurrentFolderProvider({ children }) {
  const [folderId, setFolderId] = useState(null);
  const value = useMemo(() => ({ folderId, setFolderId }), [folderId]);
  return <CurrentFolderContext.Provider value={value}>{children}</CurrentFolderContext.Provider>;
}

CurrentFolderProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export function useCurrentFolder() {
  return useContext(CurrentFolderContext);
}
