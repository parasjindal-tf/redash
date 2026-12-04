import { useState, useEffect, useRef } from "react";
import { isEqual, get, find } from "lodash";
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

function fetchVisualizationData(ref) {
  const { queryId, visualizationId } = ref;

  const promises = [axios.get(`api/queries/${queryId}/results.json`)];

  if (visualizationId) {
    promises.push(axios.get(`api/queries/${queryId}`));
  }

  return Promise.all(promises)
    .then(([resultsResponse, queryResponse]) => {
      const queryResultData = get(resultsResponse, "query_result.data", null);
      if (!queryResultData) {
        return { data: null, error: "No results available" };
      }

      if (visualizationId && queryResponse) {
        const vizList = get(queryResponse, "visualizations", []);
        const viz = find(vizList, (v) => v.id === visualizationId);
        if (viz && viz.options && viz.options.preProcessorCode) {
          const processed = runPreprocessor(queryResultData, viz.options.preProcessorCode);
          return { data: processed, error: null };
        }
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

export function fetchReferencedQueries(referencedQueries) {
  if (!referencedQueries || referencedQueries.length === 0) {
    return Promise.resolve({ results: {}, errors: {} });
  }

  const promises = referencedQueries.map((ref) =>
    fetchVisualizationData(ref).then((result) => ({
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

export default function useReferencedQueries(referencedQueries) {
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

    fetchReferencedQueries(referencedQueries).then(({ results: newResults, errors: newErrors }) => {
      setResults(newResults);
      setErrors(newErrors);
      setLoading(false);
    });
  }, [referencedQueries]); // eslint-disable-line react-hooks/exhaustive-deps

  return { referencedQueries: results, referencedQueryErrors: errors, loading };
}
