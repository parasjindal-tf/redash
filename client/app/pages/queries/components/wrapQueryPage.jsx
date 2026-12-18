import React, { useState, useEffect } from "react";
import PropTypes from "prop-types";
import LoadingState from "@/components/items-list/components/LoadingState";
import { useCurrentFolder } from "@/components/folders/CurrentFolderContext";
import { Query } from "@/services/query";
import useImmutableCallback from "@/lib/hooks/useImmutableCallback";

export default function wrapQueryPage(WrappedComponent) {
  function QueryPageWrapper({ queryId, isShared, onError, ...props }) {
    const [query, setQuery] = useState(null);
    const { folderId } = useCurrentFolder();

    const handleError = useImmutableCallback(onError);

    useEffect(() => {
      let isCancelled = false;
      let promise = Promise.resolve(Query.newQuery());
      if (queryId) {
        // Shared URLs are for users who aren't admins: the server checks the query's folders.
        promise = isShared ? Query.view({ id: queryId, folderId }) : Query.get({ id: queryId });
      }
      promise
        .then((result) => {
          if (!isCancelled) {
            setQuery(result);
          }
        })
        .catch(handleError);

      return () => {
        isCancelled = true;
      };
    }, [queryId, isShared, folderId, handleError]);

    if (!query) {
      return <LoadingState className="flex-fill" />;
    }

    return <WrappedComponent query={query} onError={onError} {...props} />;
  }

  QueryPageWrapper.propTypes = {
    queryId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    isShared: PropTypes.bool,
  };

  QueryPageWrapper.defaultProps = {
    queryId: null,
    isShared: false,
  };

  return QueryPageWrapper;
}
