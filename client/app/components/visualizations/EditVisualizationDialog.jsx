import { isEqual, extend, map, sortBy, findIndex, filter, pick, omit, includes, every, has } from "lodash";
import React, { useState, useMemo, useRef, useEffect } from "react";
import PropTypes from "prop-types";
import Modal from "antd/lib/modal";
import Select from "antd/lib/select";
import Input from "antd/lib/input";
import Button from "antd/lib/button";
import { wrap as wrapDialog, DialogPropType } from "@/components/DialogWrapper";
import Filters, { filterData } from "@/components/Filters";
import notification from "@/services/notification";
import Visualization from "@/services/visualization";
import recordEvent from "@/services/recordEvent";
import useQueryResultData from "@/lib/useQueryResultData";
import { useUniqueId } from "@/lib/hooks/useUniqueId";
import {
  registeredVisualizations,
  getDefaultVisualization,
  newVisualization,
  VisualizationType,
} from "@redash/viz/lib";
import { Renderer, Editor } from "@/components/visualizations/visualizationComponents";

import AceEditor from "react-ace";
import "ace-builds/src-noconflict/mode-javascript";
import "ace-builds/src-noconflict/theme-textmate";
import ReferencedQueriesEditor from "./ReferencedQueriesEditor";
import useReferencedQueries from "./useReferencedQueries";

import "./EditVisualizationDialog.less";

// Visualizations whose options hold per-column settings (order, visibility, format) keyed by data columns
const COLUMN_OPTIONS_TYPES = ["TABLE", "DETAILS"];

function updateQueryVisualizations(query, visualization) {
  const index = findIndex(query.visualizations, (v) => v.id === visualization.id);
  if (index > -1) {
    query.visualizations[index] = visualization;
  } else {
    // new visualization
    query.visualizations.push(visualization);
  }
  query.visualizations = [...query.visualizations]; // clone array
}

function saveVisualization(visualization) {
  if (visualization.id) {
    recordEvent("update", "visualization", visualization.id, { type: visualization.type });
  } else {
    recordEvent("create", "visualization", null, { type: visualization.type });
  }

  return Visualization.save(visualization)
    .then((result) => {
      notification.success("Visualization saved");
      return result;
    })
    .catch((error) => {
      notification.error("Visualization could not be saved");
      return Promise.reject(error);
    });
}

function confirmDialogClose(isDirty) {
  return new Promise((resolve, reject) => {
    if (isDirty) {
      Modal.confirm({
        title: "Visualization Editor",
        content: "Are you sure you want to close the editor without saving?",
        okText: "Yes",
        cancelText: "No",
        onOk: () => resolve(),
        onCancel: () => reject(),
      });
    } else {
      resolve();
    }
  });
}

function EditVisualizationDialog({ dialog, visualization, query, queryResult }) {
  const errorHandlerRef = useRef();

  const isNew = !visualization;

  const data = useQueryResultData(queryResult);
  const [filters, setFilters] = useState(data.filters);

  const filteredData = useMemo(
    () => ({
      columns: data.columns,
      rows: filterData(data.rows, filters),
    }),
    [data, filters]
  );

  const defaultState = useMemo(() => {
    const config = visualization ? registeredVisualizations[visualization.type] : getDefaultVisualization();
    // Column-based options must be matched against the preprocessor output, not the raw query result
    // (otherwise settings of columns produced by the preprocessor are dropped). Keep saved options as-is
    // here - they are normalized once the preprocessed data is ready (see effect below).
    const deferNormalization =
      !isNew && includes(COLUMN_OPTIONS_TYPES, config.type) && visualization.options.preProcessorCode;
    const options = deferNormalization
      ? visualization.options
      : config.getOptions(isNew ? {} : visualization.options, data);
    return {
      type: config.type,
      name: isNew ? config.name : visualization.name,
      options,
      originalOptions: options,
    };
  }, [data, isNew, visualization]);

  const [type, setType] = useState(defaultState.type);
  const [name, setName] = useState(defaultState.name);
  const [nameChanged, setNameChanged] = useState(false);
  const [options, setOptions] = useState(defaultState.options);
  const [originalOptions, setOriginalOptions] = useState(defaultState.originalOptions);
  const optionsTouchedRef = useRef(false);

  const [saveInProgress, setSaveInProgress] = useState(false);
  const [preprocessorDraft, setPreprocessorDraft] = useState(
    () => defaultState.options.preProcessorCode || "function preprocess(data, queries) {\n  return data;\n}"
  );
  const [preprocessorExpanded, setPreprocessorExpanded] = useState(false);

  const referencedQueries = options ? options.referencedQueries : null;
  const preProcessorCode = options ? options.preProcessorCode : null;

  const {
    referencedQueries: refQueryData,
    referencedQueryErrors: refQueryErrors,
    loading: refQueriesLoading,
  } = useReferencedQueries(referencedQueries);

  // Referenced queries are fetched asynchronously - until every alias has a result (or an error)
  // the preprocessor output is not final
  const refQueriesReady =
    !refQueriesLoading &&
    every(referencedQueries || [], (ref) => has(refQueryData, ref.alias) || has(refQueryErrors, ref.alias));

  const { processedData, processedDataReady } = useMemo(() => {
    if (!preProcessorCode) return { processedData: filteredData, processedDataReady: true };
    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function("data", "queries", preProcessorCode + "\nreturn preprocess(data, queries);");
      const result = fn({ columns: filteredData.columns, rows: [...filteredData.rows] }, refQueryData || {});
      if (result && result.columns && result.rows) {
        return { processedData: result, processedDataReady: refQueriesReady };
      }
    } catch (e) {
      // fall through on error
    }
    // Preprocessor failed - fall back to raw data, but don't treat it as final
    return { processedData: filteredData, processedDataReady: false };
  }, [filteredData, preProcessorCode, refQueryData, refQueriesReady]);

  // Match column options against the preprocessed data whenever it changes
  // (dialog opened, preprocessor applied, referenced queries loaded, filters changed)
  useEffect(() => {
    if (!includes(COLUMN_OPTIONS_TYPES, type) || !processedDataReady) return;
    const normalized = registeredVisualizations[type].getOptions(options, processedData);
    if (isEqual(normalized, options)) return;
    setOptions(normalized);
    if (!optionsTouchedRef.current) {
      // Not a user change - don't mark the dialog dirty
      setOriginalOptions(normalized);
    }
  }, [type, processedData, processedDataReady]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (errorHandlerRef.current) {
      errorHandlerRef.current.reset();
    }
  }, [data, options]);

  function onTypeChanged(newType) {
    optionsTouchedRef.current = true;
    setType(newType);

    const config = registeredVisualizations[newType];
    if (!nameChanged) {
      setName(config.name);
    }

    setOptions(config.getOptions(isNew ? {} : visualization.options, data));
  }

  function onNameChanged(newName) {
    setName(newName);
    setNameChanged(newName !== name);
  }

  function onOptionsChanged(newOptions) {
    optionsTouchedRef.current = true;
    // Normalizing against non-final data (preprocessor failed / referenced queries still loading)
    // would drop settings of preprocessor-produced columns; the effect above normalizes once data is ready
    const needsNormalization = includes(COLUMN_OPTIONS_TYPES, type) && processedDataReady;
    if (needsNormalization) {
      const config = registeredVisualizations[type];
      setOptions(config.getOptions(newOptions, processedData));
    } else {
      setOptions(newOptions);
    }
  }

  function save() {
    setSaveInProgress(true);
    let visualizationOptions = options;
    if (type === "TABLE") {
      visualizationOptions = omit(visualizationOptions, ["paginationSize"]);
    }

    const visualizationData = extend(newVisualization(type), visualization, {
      name,
      options: visualizationOptions,
      query_id: query.id,
    });
    saveVisualization(visualizationData).then((savedVisualization) => {
      updateQueryVisualizations(query, savedVisualization);
      dialog.close(savedVisualization);
    });
  }

  function dismiss() {
    const optionsChanged = !isEqual(options, originalOptions);
    confirmDialogClose(nameChanged || optionsChanged)
      .then(dialog.dismiss)
      .catch(() => {});
  }

  // When editing existing visualization chart type selector is disabled, so add only existing visualization's
  // descriptor there (to properly render the component). For new visualizations show all types except of deprecated
  const availableVisualizations = isNew
    ? filter(sortBy(registeredVisualizations, ["name"]), (vis) => !vis.isDeprecated)
    : pick(registeredVisualizations, [type]);

  const vizTypeId = useUniqueId("visualization-type");
  const vizNameId = useUniqueId("visualization-name");

  return (
    <Modal
      {...dialog.props}
      wrapClassName="ant-modal-fullscreen"
      title="Visualization Editor"
      okText="Save"
      okButtonProps={{
        loading: saveInProgress,
        disabled: saveInProgress,
      }}
      onOk={save}
      onCancel={dismiss}
      wrapProps={{ "data-test": "EditVisualizationDialog" }}
    >
      <div className="edit-visualization-dialog">
        <div className="visualization-settings">
          <div className="m-b-15">
            <label htmlFor={vizTypeId}>Visualization Type</label>
            <Select
              data-test="VisualizationType"
              id={vizTypeId}
              className="w-100"
              disabled={!isNew}
              virtual={false}
              value={type}
              onChange={onTypeChanged}
            >
              {map(availableVisualizations, (vis) => (
                <Select.Option key={vis.type} data-test={"VisualizationType." + vis.type}>
                  {vis.name}
                </Select.Option>
              ))}
            </Select>
          </div>
          <div className="m-b-15">
            <label htmlFor={vizNameId}>Visualization Name</label>
            <Input
              data-test="VisualizationName"
              id={vizNameId}
              className="w-100"
              value={name}
              onChange={(event) => onNameChanged(event.target.value)}
            />
          </div>
          {/* --- Referenced Queries / Visualizations --- */}
          <div className="m-b-15">
            <label htmlFor="referenced-queries">Referenced Queries</label>
            <p className="text-muted" style={{ fontSize: 12 }}>
              Add queries and optionally pick a visualization to get pre-processed data. Available in the preprocessor as <code>queries.alias</code>.
            </p>
            <ReferencedQueriesEditor
              referencedQueries={options.referencedQueries || []}
              onChange={(refs) => onOptionsChanged({ ...options, referencedQueries: refs })}
            />
          </div>
          {/* --- Data Pre-Processor JS Editor --- */}
          <div className="m-b-15">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label htmlFor="preprocessor-editor" style={{ marginBottom: 0 }}>Data Pre-Processor (JS)</label>
              <Button
                size="small"
                type="link"
                onClick={() => setPreprocessorExpanded(!preprocessorExpanded)}
                style={{ padding: 0, fontSize: 12 }}
              >
                <i className={`zmdi zmdi-${preprocessorExpanded ? "unfold-less" : "unfold-more"}`} aria-hidden="true" />{" "}
                {preprocessorExpanded ? "Collapse" : "Expand"}
              </Button>
            </div>
            <p className="text-muted" style={{ fontSize: 12, marginTop: 2 }}>
              Transform <code>data</code> before rendering. Referenced queries are available via <code>queries.alias</code>.
            </p>
            <AceEditor
              mode="javascript"
              theme="textmate"
              name="preprocessor-editor"
              value={preprocessorDraft}
              onChange={(value) => setPreprocessorDraft(value)}
              width="100%"
              height={preprocessorExpanded ? "400px" : "150px"}
              fontSize={13}
              showPrintMargin={false}
              editorProps={{ $blockScrolling: Infinity }}
              setOptions={{ useWorker: false }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
              <Button
                type="primary"
                size="small"
                style={{
                  backgroundColor: preprocessorDraft !== (options.preProcessorCode || "") ? "#52c41a" : undefined,
                  borderColor: preprocessorDraft !== (options.preProcessorCode || "") ? "#52c41a" : undefined,
                }}
                onClick={() => {
                  // Don't normalize here - current processedData is the output of the previous code.
                  // The effect re-normalizes columns once the new code has run.
                  optionsTouchedRef.current = true;
                  setOptions({ ...options, preProcessorCode: preprocessorDraft });
                }}
              >
                Apply Preprocessor
              </Button>
            </div>
          </div>
          <div data-test="VisualizationEditor">
            <Editor
              type={type}
              data={processedData}
              options={options}
              visualizationName={name}
              onOptionsChange={onOptionsChanged}
            />
          </div>
        </div>
        <div className="visualization-preview">
          <label htmlFor="visualization-preview" className="invisible hidden-xs">
            Preview
          </label>
          <Filters filters={filters} onChange={setFilters} />
          <div className="scrollbox" data-test="VisualizationPreview">
            <Renderer
              type={type}
              data={processedData}
              options={options}
              skipPreprocessor
              visualizationName={name}
              onOptionsChange={onOptionsChanged}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}

EditVisualizationDialog.propTypes = {
  dialog: DialogPropType.isRequired,
  query: PropTypes.object.isRequired, // eslint-disable-line react/forbid-prop-types
  visualization: VisualizationType,
  queryResult: PropTypes.object.isRequired, // eslint-disable-line react/forbid-prop-types
};

EditVisualizationDialog.defaultProps = {
  visualization: null,
};

export default wrapDialog(EditVisualizationDialog);
