import React, { useState, useEffect, useCallback } from "react";
import { map, get, find } from "lodash";
import Button from "antd/lib/button";
import Input from "antd/lib/input";
import Select from "antd/lib/select";
import Tag from "antd/lib/tag";
import Tooltip from "antd/lib/tooltip";
import DeleteOutlinedIcon from "@ant-design/icons/DeleteOutlined";
import PlusOutlinedIcon from "@ant-design/icons/PlusOutlined";
import QuerySelector from "@/components/QuerySelector";
import { axios } from "@/services/axios";

function isValidAlias(alias) {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias);
}

function VisualizationCard({ entry, index, onAliasChange, onVisualizationChange, onRemove }) {
  const [visualizations, setVisualizations] = useState([]);
  const [columns, setColumns] = useState(null);
  const [loadingColumns, setLoadingColumns] = useState(false);

  useEffect(() => {
    if (!entry.queryId) return;
    setLoadingColumns(true);

    Promise.all([
      axios.get(`api/queries/${entry.queryId}`),
      axios.get(`api/queries/${entry.queryId}/results.json`),
    ])
      .then(([queryResponse, resultsResponse]) => {
        const vizList = get(queryResponse, "visualizations", []);
        setVisualizations(vizList);

        const queryResultData = get(resultsResponse, "query_result.data", null);
        if (!queryResultData) {
          setColumns([]);
          return;
        }

        const selectedViz = entry.visualizationId
          ? find(vizList, (v) => v.id === entry.visualizationId)
          : null;

        if (selectedViz && selectedViz.options && selectedViz.options.preProcessorCode) {
          try {
            // eslint-disable-next-line no-new-func
            const fn = new Function(
              "data",
              "queries",
              selectedViz.options.preProcessorCode + "\nreturn preprocess(data, queries);"
            );
            const result = fn(
              { columns: queryResultData.columns, rows: [...queryResultData.rows] },
              {}
            );
            if (result && result.columns) {
              setColumns(result.columns);
              return;
            }
          } catch (e) {
            // fall through to raw columns
          }
        }
        setColumns(queryResultData.columns || []);
      })
      .catch(() => {
        setColumns([]);
      })
      .finally(() => {
        setLoadingColumns(false);
      });
  }, [entry.queryId, entry.visualizationId]);

  const aliasValid = isValidAlias(entry.alias);

  return (
    <div
      style={{
        border: "1px solid #e8e8e8",
        borderRadius: 4,
        padding: 12,
        marginBottom: 8,
        background: "#fafafa",
      }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <code style={{ whiteSpace: "nowrap", color: "#595959" }}>queries.</code>
        <Input
          size="small"
          style={{ width: 140, fontFamily: "monospace" }}
          value={entry.alias}
          onChange={(e) => onAliasChange(index, e.target.value)}
          placeholder="alias"
          status={!aliasValid && entry.alias ? "error" : undefined}
        />
        <span style={{ flex: 1, color: "#8c8c8c", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {entry.queryName || `Query #${entry.queryId}`}
        </span>
        <Button type="text" size="small" danger icon={<DeleteOutlinedIcon />} onClick={() => onRemove(index)} />
      </div>
      {visualizations.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          <span style={{ fontSize: 12, color: "#595959", marginRight: 8 }}>Visualization:</span>
          <Select
            size="small"
            style={{ width: 220 }}
            value={entry.visualizationId || undefined}
            placeholder="Raw query data"
            allowClear
            onChange={(vizId) => {
              const viz = find(visualizations, (v) => v.id === vizId);
              onVisualizationChange(index, vizId || null, viz ? viz.name : null);
            }}
          >
            {map(visualizations, (viz) => (
              <Select.Option key={viz.id} value={viz.id}>
                {viz.name} ({viz.type})
              </Select.Option>
            ))}
          </Select>
          {entry.visualizationId && (
            <span style={{ fontSize: 11, color: "#52c41a", marginLeft: 8 }}>
              Pre-processed data will be used
            </span>
          )}
        </div>
      )}
      {!aliasValid && entry.alias && (
        <div style={{ color: "#ff4d4f", fontSize: 11, marginBottom: 4 }}>
          Alias must be a valid JS identifier (letters, numbers, underscores; cannot start with a number)
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {loadingColumns && <span style={{ color: "#8c8c8c", fontSize: 12 }}>Loading columns...</span>}
        {columns &&
          columns.length === 0 && <span style={{ color: "#8c8c8c", fontSize: 12 }}>No results available</span>}
        {columns &&
          map(columns, (col) => (
            <Tooltip key={col.name} title={col.type}>
              <Tag style={{ fontSize: 11 }}>
                {col.name}
                <span style={{ color: "#8c8c8c" }}> : {col.type}</span>
              </Tag>
            </Tooltip>
          ))}
      </div>
    </div>
  );
}

export default function ReferencedQueriesEditor({ referencedQueries, onChange }) {
  const [entries, setEntries] = useState(referencedQueries || []);
  const [showSelector, setShowSelector] = useState(false);

  const updateEntries = useCallback(
    (newEntries) => {
      setEntries(newEntries);
      onChange(newEntries);
    },
    [onChange]
  );

  function handleQuerySelected(query) {
    if (!query) return;
    const baseName = query.name
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .replace(/^(\d)/, "_$1")
      .replace(/_+/g, "_")
      .slice(0, 20);

    const existingAliases = entries.map((e) => e.alias);
    let alias = baseName;
    let counter = 1;
    while (existingAliases.includes(alias)) {
      alias = `${baseName}_${counter}`;
      counter++;
    }

    const newEntry = {
      alias,
      queryId: query.id,
      queryName: query.name,
      visualizationId: null,
      visualizationName: null,
    };
    updateEntries([...entries, newEntry]);
    setShowSelector(false);
  }

  function handleAliasChange(index, newAlias) {
    const updated = [...entries];
    updated[index] = { ...updated[index], alias: newAlias };
    updateEntries(updated);
  }

  function handleVisualizationChange(index, vizId, vizName) {
    const updated = [...entries];
    updated[index] = { ...updated[index], visualizationId: vizId, visualizationName: vizName };
    updateEntries(updated);
  }

  function handleRemove(index) {
    const updated = entries.filter((_, i) => i !== index);
    updateEntries(updated);
  }

  return (
    <div>
      {entries.map((entry, index) => (
        <VisualizationCard
          key={`${entry.queryId}-${index}`}
          entry={entry}
          index={index}
          onAliasChange={handleAliasChange}
          onVisualizationChange={handleVisualizationChange}
          onRemove={handleRemove}
        />
      ))}
      {showSelector ? (
        <div style={{ marginBottom: 8 }}>
          <QuerySelector type="select" onChange={handleQuerySelected} className="w-100" />
          <Button size="small" style={{ marginTop: 4 }} onClick={() => setShowSelector(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="small" icon={<PlusOutlinedIcon />} onClick={() => setShowSelector(true)}>
          Add Query
        </Button>
      )}
    </div>
  );
}
