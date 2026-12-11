import { isEqual, map, find, fromPairs, isEmpty } from "lodash";
import React, { useState, useMemo, useEffect, useRef } from "react";
import PropTypes from "prop-types";
import PlainButton from "@/components/PlainButton";
import { downloadFilteredCsv, getDownloadColumns } from "@/lib/downloadData";
import useQueryResultData from "@/lib/useQueryResultData";
import useImmutableCallback from "@/lib/hooks/useImmutableCallback";
import Filters, { FiltersType, filterData } from "@/components/Filters";
import { VisualizationType } from "@redash/viz/lib";
import { Renderer } from "@/components/visualizations/visualizationComponents";
import useReferencedQueries from "./useReferencedQueries";

function combineFilters(localFilters, globalFilters) {
  // tiny optimization - to avoid unnecessary updates
  if (localFilters.length === 0 || globalFilters.length === 0) {
    return localFilters;
  }

  return map(localFilters, (localFilter) => {
    const globalFilter = find(globalFilters, (f) => f.name === localFilter.name);
    if (globalFilter) {
      return {
        ...localFilter,
        current: globalFilter.current,
        ...(globalFilter.filterMode === "numeric" && {
          operator: globalFilter.operator,
          operand: globalFilter.operand,
          operandMax: globalFilter.operandMax,
        }),
      };
    }
    return localFilter;
  });
}

function areFiltersEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }

  a = fromPairs(map(a, (item) => [item.name, item]));
  b = fromPairs(map(b, (item) => [item.name, item]));

  return isEqual(a, b);
}

export default function VisualizationRenderer(props) {
  const data = useQueryResultData(props.queryResult);
  const [filters, setFilters] = useState(() => combineFilters(data.filters, props.filters)); // lazy initialization
  const filtersRef = useRef();
  filtersRef.current = filters;

  const handleFiltersChange = useImmutableCallback((newFilters) => {
    if (!areFiltersEqual(newFilters, filters)) {
      setFilters(newFilters);
      props.onFiltersChange(newFilters);
    }
  });

  // Reset local filters when query results updated
  useEffect(() => {
    handleFiltersChange(combineFilters(data.filters, props.filters));
  }, [data.filters, props.filters, handleFiltersChange]);

  // Update local filters when global filters changed.
  // For correct behavior need to watch only `props.filters` here,
  // therefore using ref to access current local filters
  useEffect(() => {
    handleFiltersChange(combineFilters(filtersRef.current, props.filters));
  }, [props.filters, handleFiltersChange]);

  const filteredData = useMemo(
    () => ({
      columns: data.columns,
      rows: filterData(data.rows, filters),
    }),
    [data, filters]
  );

  const { referencedQueries: refQueryData, referencedQueryErrors } = useReferencedQueries(
    props.visualization.options ? props.visualization.options.referencedQueries : null
  );

  const processedData = useMemo(() => {
    const code = props.visualization.options && props.visualization.options.preProcessorCode;
    if (!code) return filteredData;
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function("data", "queries", code + "\nreturn preprocess(data, queries);");
      const result = fn(
        { columns: filteredData.columns, rows: [...filteredData.rows] },
        refQueryData || {}
      );
      if (result && result.columns && result.rows) return result;
    } catch (e) {
      console.error("Preprocessor error:", e);
    }
    return filteredData;
  }, [filteredData, props.visualization.options, refQueryData]);

  const { showFilters, visualization } = props;
  const [showDataTable, setShowDataTable] = useState(false);

  const isTableViz = visualization.type === "TABLE";

  let options = { ...visualization.options };

  // define pagination size based on context for Table visualization
  if (visualization.type === "TABLE") {
    options.paginationSize = props.context === "widget" ? "small" : "default";
    if (props.showAllRows) {
      options.itemsPerPage = Math.max(processedData.rows.length, 1); // single page (pagination hides itself)
    }
  }

  const effectiveType = showDataTable && !isTableViz ? "TABLE" : visualization.type;
  const effectiveOptions = showDataTable && !isTableViz
    ? { itemsPerPage: 25 }
    : options;

  const toggleButton = !isTableViz ? (
    <PlainButton
      className="btn btn-sm btn-default btn-transparent m-b-5"
      onClick={() => setShowDataTable(!showDataTable)}
      style={{ fontSize: "12px" }}
    >
      <i className={`zmdi zmdi-${showDataTable ? "chart" : "view-list"}`} aria-hidden="true" />{" "}
      {showDataTable ? "Show Chart" : "Show Data"}
    </PlainButton>
  ) : null;

  const hasActiveFilters = filters.some(
    (f) => f.filterMode === "numeric" ? f.operand !== null && f.operand !== undefined : f.current
  );
  const downloadButton = hasActiveFilters ? (
    <PlainButton
      className="btn btn-sm btn-default btn-transparent m-b-5 m-l-5"
      onClick={() =>
        downloadFilteredCsv(
          getDownloadColumns(visualization, processedData.columns),
          processedData.rows,
          visualization.name || "filtered_data"
        )
      }
      style={{ fontSize: "12px" }}
    >
      <i className="zmdi zmdi-download" aria-hidden="true" /> Download Filtered CSV
    </PlainButton>
  ) : null;

  return (
    <Renderer
      key={`visualization${visualization.id}`}
      type={effectiveType}
      options={effectiveOptions}
      data={processedData}
      skipPreprocessor
      visualizationName={visualization.name}
      addonBefore={
        <>
          {!isEmpty(referencedQueryErrors) && (
            <div style={{ color: "#ff4d4f", fontSize: 12, padding: "4px 8px", background: "#fff2f0", borderRadius: 4, marginBottom: 4 }}>
              {map(referencedQueryErrors, (error, alias) => (
                <div key={alias}>Referenced query <strong>{alias}</strong>: {error}</div>
              ))}
            </div>
          )}
          {showFilters && <Filters filters={filters} onChange={handleFiltersChange} />}
          <div className="hidden-print" style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
            {toggleButton}
            {downloadButton}
          </div>
        </>
      }
    />
  );
}

VisualizationRenderer.propTypes = {
  visualization: VisualizationType.isRequired,
  queryResult: PropTypes.object.isRequired, // eslint-disable-line react/forbid-prop-types
  showFilters: PropTypes.bool,
  filters: FiltersType,
  onFiltersChange: PropTypes.func,
  context: PropTypes.oneOf(["query", "widget"]).isRequired,
  showAllRows: PropTypes.bool, // Table: no pagination (dashboard PDF export)
};

VisualizationRenderer.defaultProps = {
  showFilters: true,
  filters: [],
  onFiltersChange: () => {},
  showAllRows: false,
};
