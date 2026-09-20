import { extend } from "lodash";
import React, { useState, useCallback } from "react";
import Upload from "antd/lib/upload";
import Button from "antd/lib/button";
import Alert from "antd/lib/alert";
import UploadOutlinedIcon from "@ant-design/icons/UploadOutlined";
import { axios } from "@/services/axios";
import notification from "@/services/notification";
import QueryResult from "@/services/query-result";
import QueryEditorControls from "@/components/queries/QueryEditor/QueryEditorControls";

const { Dragger } = Upload;

const CsvUploadEditor = React.forwardRef(function CsvUploadEditor(
  {
    value,
    onChange,
    dataSourceId,
    queryId,
    executeQuery,
    saveQuery,
    query,
    setQuery,
    schema,
    autocompleteEnabled,
    onSelectionChange,
    syntax,
    ...props
  },
  ref
) {
  const [uploading, setUploading] = useState(false);
  const [uploadedFile, setUploadedFile] = useState(value || null);

  const handleUpload = useCallback(
    (file) => {
      if (!dataSourceId) {
        notification.error("No data source selected.");
        return false;
      }

      setUploading(true);

      const doUpload = (resolvedQueryId) => {
        const formData = new FormData();
        formData.append("file", file);
        if (resolvedQueryId) {
          formData.append("query_id", resolvedQueryId);
        }

        return axios
          .post(`api/data_sources/${dataSourceId}/upload`, formData, {
            headers: { "Content-Type": "multipart/form-data" },
          })
          .then((response) => {
            setUploadedFile(file.name);
            if (onChange) {
              onChange(file.name);
            }
            notification.success("File uploaded successfully.");

            if (executeQuery && response && response.query_result) {
              executeQuery(0, () => new QueryResult({
                query_result: response.query_result,
              }));
            }
          })
          .catch((error) => {
            const message = error.response?.data?.message || error.message || "Upload failed.";
            notification.error(message);
          })
          .finally(() => {
            setUploading(false);
          });
      };

      if (!queryId && saveQuery && query) {
        const updatedQuery = extend(query.clone(), { query: file.name });
        if (setQuery) {
          setQuery(updatedQuery);
        }
        saveQuery()
          .then((savedQuery) => {
            doUpload(savedQuery ? savedQuery.id : undefined);
          })
          .catch(() => {
            doUpload(undefined);
          });
      } else {
        doUpload(queryId);
      }

      return false;
    },
    [dataSourceId, queryId, onChange, executeQuery, saveQuery, query, setQuery]
  );

  const hasFile = !!(uploadedFile || value);

  return (
    <div className="csv-upload-editor" style={{ padding: "15px", height: "100%" }}>
      {hasFile ? (
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0" }}>
          <Alert
            message={`File: ${uploadedFile || value}`}
            type="success"
            showIcon
            style={{ flex: 1, margin: 0 }}
          />
          <Upload
            accept=".csv,.tsv,.txt"
            beforeUpload={handleUpload}
            showUploadList={false}
            disabled={uploading}>
            <Button size="small" icon={<UploadOutlinedIcon />} loading={uploading}>
              Replace
            </Button>
          </Upload>
        </div>
      ) : (
        <Dragger
          accept=".csv,.tsv,.txt"
          beforeUpload={handleUpload}
          showUploadList={false}
          disabled={uploading}
          style={{ padding: "20px" }}>
          <p className="ant-upload-drag-icon">
            <UploadOutlinedIcon />
          </p>
          <p className="ant-upload-text">
            {uploading ? "Uploading..." : "Click or drag CSV/TSV file to upload"}
          </p>
          <p className="ant-upload-hint">Supports CSV and TSV files up to 50MB</p>
        </Dragger>
      )}
    </div>
  );
});

CsvUploadEditor.Controls = QueryEditorControls;

export default CsvUploadEditor;
