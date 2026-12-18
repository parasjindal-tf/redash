import { useState, useEffect, useRef } from "react";
import { isEqual, get, find, has } from "lodash";
import { axios } from "@/services/axios";

export function runPreprocessor(data, preProcessorCode, queries = {}) {
  if (!preProcessorCode) return data;
  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function("data", "queries", preProcessorCode + "\nreturn preprocess(data, queries);");
    const result = fn({ columns: data.columns, rows: [...data.rows] }, queries);
    if (result && result.columns && result.rows) return result;
  } catch (e) {
    // return original data on error
  }
  return data;
}

// The referenced visualization's pre-processor code. Saved visualizations come with it
// (`referenced_pre_processors`), because only admins can fetch other queries; unsaved ones (while an admin
// edits a chart) fetch the query.
function getPreProcessorCode(queryId, visualizationId, preProcessors) {
  if (!visualizationId) {
    return Promise.resolve(null);
  }
  if (has(preProcessors, String(visualizationId))) {
    return Promise.resolve(preProcessors[visualizationId]);
  }
  return axios.get(`api/queries/${queryId}`).then((queryResponse) => {
    const viz = find(get(queryResponse, "visualizations", []), (v) => v.id === visualizationId);
    return get(viz, "options.preProcessorCode", null);
  });
}

function fetchVisualizationData(ref, preProcessors) {
  const { queryId, visualizationId } = ref;

  return Promise.all([
    axios.get(`api/queries/${queryId}/results.json`),
    getPreProcessorCode(queryId, visualizationId, preProcessors),
  ])
    .then(([resultsResponse, preProcessorCode]) => {
      const queryResultData = get(resultsResponse, "query_result.data", null);
      if (!queryResultData) {
        return { data: null, error: "No results available" };
      }

      if (preProcessorCode) {
        return { data: runPreprocessor(queryResultData, preProcessorCode), error: null };
      }

      return { data: queryResultData, error: null };
    })
    .catch((error) => {
      const status = get(error, "response.status");
      const message =
        status === 403
          ? "No access to this query"
          : get(error, "response.data.message", "Failed to load query results");
      return { data: null, error: message };
    });
}

// preProcessors: the visualization's `referenced_pre_processors`, if it has been saved.
export function fetchReferencedQueries(referencedQueries, preProcessors = null) {
  if (!referencedQueries || referencedQueries.length === 0) {
    return Promise.resolve({ results: {}, errors: {} });
  }

  const promises = referencedQueries.map((ref) =>
    fetchVisualizationData(ref, preProcessors).then((result) => ({
      alias: ref.alias,
      ...result,
    }))
  );

  return Promise.all(promises).then((fetchedResults) => {
    const results = {};
    const errors = {};

    fetchedResults.forEach(({ alias, data, error }) => {
      if (data) {
        results[alias] = data;
      }
      if (error) {
        errors[alias] = error;
      }
    });

    return { results, errors };
  });
}

export default function useReferencedQueries(referencedQueries, preProcessors = null) {
  const [results, setResults] = useState({});
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const prevRef = useRef(null);

  useEffect(() => {
    if (!referencedQueries || referencedQueries.length === 0) {
      if (Object.keys(results).length > 0) {
        setResults({});
        setErrors({});
      }
      return;
    }

    if (isEqual(prevRef.current, referencedQueries)) {
      return;
    }
    prevRef.current = referencedQueries;

    setLoading(true);

    fetchReferencedQueries(referencedQueries, preProcessors).then(({ results: newResults, errors: newErrors }) => {
      setResults(newResults);
      setErrors(newErrors);
      setLoading(false);
    });
  }, [referencedQueries]); // eslint-disable-line react-hooks/exhaustive-deps

  return { referencedQueries: results, referencedQueryErrors: errors, loading };
}
