import { getDownloadColumns, getDownloadColumnNames } from "./downloadData";

// The full viz-lib entry pulls in plotly, which jest can't load; use the real table getOptions only
jest.mock("@redash/viz/lib", () => ({
  registeredVisualizations: {
    TABLE: { getOptions: jest.requireActual("@redash/viz/lib/visualizations/table/getOptions").default },
  },
}));

const columns = [
  { name: "a", type: "integer" },
  { name: "b", type: "string" },
  { name: "c", type: "string" },
];

function table(tableColumns) {
  return { type: "TABLE", options: { columns: tableColumns } };
}

describe("getDownloadColumns", () => {
  it("keeps all columns for non-table visualizations", () => {
    expect(getDownloadColumns({ type: "CHART", options: {} }, columns)).toEqual(columns);
  });

  it("keeps all columns when table column settings were never edited", () => {
    expect(getDownloadColumns({ type: "TABLE", options: {} }, columns)).toEqual(columns);
  });

  it("drops hidden columns and follows the table editor column order", () => {
    const visualization = table([
      { name: "c", visible: true },
      { name: "a", visible: true },
      { name: "b", visible: false },
    ]);
    expect(getDownloadColumns(visualization, columns)).toEqual([columns[2], columns[0]]);
  });

  it("keeps original column objects (headers unchanged)", () => {
    const visualization = table([{ name: "a", visible: true, title: "Renamed" }]);
    expect(getDownloadColumns(visualization, columns)[0]).toBe(columns[0]);
  });
});

describe("getDownloadColumnNames", () => {
  it("is empty when the full result should be downloaded", () => {
    expect(getDownloadColumnNames({ type: "TABLE", options: {} }, columns)).toEqual([]);
    expect(getDownloadColumnNames({ type: "CHART", options: {} }, columns)).toEqual([]);
  });

  it("lists visible columns in table order", () => {
    const visualization = table([
      { name: "b", visible: true },
      { name: "a", visible: false },
      { name: "c", visible: true },
    ]);
    expect(getDownloadColumnNames(visualization, columns)).toEqual(["b", "c"]);
  });
});
