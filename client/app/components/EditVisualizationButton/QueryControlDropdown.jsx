import React, { useCallback, useMemo } from "react";
import PropTypes from "prop-types";
import Dropdown from "antd/lib/dropdown";
import Menu from "antd/lib/menu";
import Button from "antd/lib/button";
import PlainButton from "@/components/PlainButton";
import { clientConfig } from "@/services/auth";
import useQueryResultData from "@/lib/useQueryResultData";
import useReferencedQueries from "@/components/visualizations/useReferencedQueries";
import {
  downloadFilteredCsv,
  downloadFilteredTsv,
  downloadFilteredExcel,
  getDownloadColumns,
  getDownloadColumnNames,
} from "@/lib/downloadData";

import PlusCircleFilledIcon from "@ant-design/icons/PlusCircleFilled";
import ShareAltOutlinedIcon from "@ant-design/icons/ShareAltOutlined";
import FileOutlinedIcon from "@ant-design/icons/FileOutlined";
import FileExcelOutlinedIcon from "@ant-design/icons/FileExcelOutlined";
import EllipsisOutlinedIcon from "@ant-design/icons/EllipsisOutlined";

import QueryResultsLink from "./QueryResultsLink";

function usePreprocessedData(queryResult, visualization) {
  const rawData = useQueryResultData(queryResult);
  const vizOptions = visualization && visualization.options;
  const refQueriesConfig = vizOptions ? vizOptions.referencedQueries : null;
  const { referencedQueries: refQueryData } = useReferencedQueries(
    refQueriesConfig,
    visualization && visualization.referenced_pre_processors
  );

  return useMemo(() => {
    const code = vizOptions && vizOptions.preProcessorCode;
    if (!code) return null;

    const data = { columns: rawData.columns, rows: rawData.rows };
    if (!data.columns || !data.rows) return null;

    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function("data", "queries", code + "\nreturn preprocess(data, queries);");
      const result = fn({ columns: data.columns, rows: [...data.rows] }, refQueryData || {});
      if (result && result.columns && result.rows) return result;
    } catch (e) {
      console.error("Preprocessor error in download:", e);
    }
    return null;
  }, [rawData, vizOptions, refQueryData]);
}

export default function QueryControlDropdown(props) {
  const processedData = usePreprocessedData(props.queryResult, props.visualization);
  const hasPreprocessor = !!(
    props.visualization &&
    props.visualization.options &&
    props.visualization.options.preProcessorCode
  );
  const vizName = (props.visualization && props.visualization.name) || props.query.name || "data";
  const queryResultData = useQueryResultData(props.queryResult);
  const downloadColumnNames = useMemo(
    () => getDownloadColumnNames(props.visualization, queryResultData.columns),
    [props.visualization, queryResultData.columns]
  );

  const handleDownload = useCallback(
    (fileType) => {
      const data = processedData;
      if (!data) return;
      const columns = getDownloadColumns(props.visualization, data.columns);
      if (fileType === "csv") downloadFilteredCsv(columns, data.rows, vizName);
      else if (fileType === "tsv") downloadFilteredTsv(columns, data.rows, vizName);
      else if (fileType === "xlsx") downloadFilteredExcel(columns, data.rows, vizName);
    },
    [processedData, props.visualization, vizName]
  );

  const downloadDisabled = props.queryExecuting || !props.queryResult.getData || !props.queryResult.getData();

  const menu = (
    <Menu>
      {!props.query.isNew() && (!props.query.is_draft || !props.query.is_archived) && (
        <Menu.Item>
          <PlainButton onClick={() => props.openAddToDashboardForm(props.selectedTab)}>
            <PlusCircleFilledIcon /> Add to Dashboard
          </PlainButton>
        </Menu.Item>
      )}
      {!clientConfig.disablePublicUrls && !props.query.isNew() && (
        <Menu.Item>
          <PlainButton
            onClick={() => props.showEmbedDialog(props.query, props.selectedTab)}
            data-test="ShowEmbedDialogButton"
          >
            <ShareAltOutlinedIcon /> Embed Elsewhere
          </PlainButton>
        </Menu.Item>
      )}
      <Menu.Item>
        {hasPreprocessor && processedData ? (
          <PlainButton disabled={downloadDisabled} onClick={() => handleDownload("csv")}>
            <FileOutlinedIcon /> Download as CSV File
          </PlainButton>
        ) : (
          <QueryResultsLink
            fileType="csv"
            disabled={downloadDisabled}
            query={props.query}
            queryResult={props.queryResult}
            embed={props.embed}
            apiKey={props.apiKey}
            columns={downloadColumnNames}
          >
            <FileOutlinedIcon /> Download as CSV File
          </QueryResultsLink>
        )}
      </Menu.Item>
      <Menu.Item>
        {hasPreprocessor && processedData ? (
          <PlainButton disabled={downloadDisabled} onClick={() => handleDownload("tsv")}>
            <FileOutlinedIcon /> Download as TSV File
          </PlainButton>
        ) : (
          <QueryResultsLink
            fileType="tsv"
            disabled={downloadDisabled}
            query={props.query}
            queryResult={props.queryResult}
            embed={props.embed}
            apiKey={props.apiKey}
            columns={downloadColumnNames}
          >
            <FileOutlinedIcon /> Download as TSV File
          </QueryResultsLink>
        )}
      </Menu.Item>
      <Menu.Item>
        {hasPreprocessor && processedData ? (
          <PlainButton disabled={downloadDisabled} onClick={() => handleDownload("xlsx")}>
            <FileExcelOutlinedIcon /> Download as Excel File
          </PlainButton>
        ) : (
          <QueryResultsLink
            fileType="xlsx"
            disabled={downloadDisabled}
            query={props.query}
            queryResult={props.queryResult}
            embed={props.embed}
            apiKey={props.apiKey}
            columns={downloadColumnNames}
          >
            <FileExcelOutlinedIcon /> Download as Excel File
          </QueryResultsLink>
        )}
      </Menu.Item>
    </Menu>
  );

  return (
    <Dropdown trigger={["click"]} overlay={menu} overlayClassName="query-control-dropdown-overlay">
      <Button data-test="QueryControlDropdownButton">
        <EllipsisOutlinedIcon rotate={90} />
      </Button>
    </Dropdown>
  );
}

QueryControlDropdown.propTypes = {
  query: PropTypes.object.isRequired,
  queryResult: PropTypes.object,
  queryExecuting: PropTypes.bool.isRequired,
  showEmbedDialog: PropTypes.func.isRequired,
  embed: PropTypes.bool,
  apiKey: PropTypes.string,
  selectedTab: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  openAddToDashboardForm: PropTypes.func.isRequired,
  visualization: PropTypes.object,
};

QueryControlDropdown.defaultProps = {
  queryResult: {},
  embed: false,
  apiKey: "",
  selectedTab: "",
  visualization: null,
};
