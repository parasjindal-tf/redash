import { compact, filter, get, isEqual, keyBy, map, sortBy } from "lodash";
import { registeredVisualizations } from "@redash/viz/lib";

// Table visualizations download only their visible columns, in the order set in the table editor
// (same column options the table renders with). Other visualization types keep all columns.
export function getDownloadColumns(visualization, columns) {
  if (get(visualization, "type") !== "TABLE") return columns;
  const columnsByName = keyBy(columns, "name");
  const { columns: tableColumns } = registeredVisualizations.TABLE.getOptions(visualization.options, { columns });
  return compact(map(sortBy(filter(tableColumns, "visible"), "order"), (col) => columnsByName[col.name]));
}

// Column names for the results download endpoint; empty when the full result should be downloaded
export function getDownloadColumnNames(visualization, columns) {
  const names = map(getDownloadColumns(visualization, columns), "name");
  return isEqual(names, map(columns, "name")) ? [] : names;
}

function escapeCsvValue(value, delimiter) {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  if (str.includes(delimiter) || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function dataToDelimited(columns, rows, delimiter) {
  const header = map(columns, (col) => escapeCsvValue(col.friendly_name || col.name, delimiter)).join(delimiter);
  const body = map(rows, (row) =>
    map(columns, (col) => escapeCsvValue(row[col.name], delimiter)).join(delimiter)
  ).join("\n");
  return `${header}\n${body}`;
}

export function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadFilteredCsv(columns, rows, filename = "filtered_data") {
  const content = dataToDelimited(columns, rows, ",");
  triggerDownload(content, `${filename}.csv`, "text/csv;charset=utf-8");
}

export function downloadFilteredTsv(columns, rows, filename = "filtered_data") {
  const content = dataToDelimited(columns, rows, "\t");
  triggerDownload(content, `${filename}.tsv`, "text/tab-separated-values;charset=utf-8");
}

export function downloadFilteredExcel(columns, rows, filename = "filtered_data") {
  const content = dataToDelimited(columns, rows, ",");
  triggerDownload(content, `${filename}.xlsx`, "text/csv;charset=utf-8");
}
