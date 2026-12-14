import { filter, get, isArray, isNil, isObject, map, max, sortBy, sum, trim } from "lodash";
import moment from "moment";
import { registeredVisualizations } from "@redash/viz/lib";
import { Plotly } from "@redash/viz/lib/visualizations/chart/plotly";
import { WidgetTypeEnum } from "@/services/widget";
import notoSansRegularUrl from "@/assets/fonts/noto-sans/NotoSans-Regular.ttf";
import notoSansBoldUrl from "@/assets/fonts/noto-sans/NotoSans-Bold.ttf";

// A4 portrait, in mm
const PAGE_HEIGHT = 297;
const MARGIN = 10;
const CONTENT_WIDTH = 210 - 2 * MARGIN;
const GAP = 6;

// Charts are rendered by Plotly at this size (px) and scaled to the page width
const CHART_WIDTH = 1000;
const CHART_SCALE = 2;

const TABLE_FONT_SIZE = 7;
const TABLE_CELL_PADDING = 1.5;

const TEXT_COLOR = [51, 51, 51];
const MUTED_COLOR = [120, 120, 120];

// jsPDF's built-in fonts can't draw characters such as ₹: it then writes the text with a gap after every
// character but measures it without them, so table cells overflow. Noto Sans covers them.
const FONT = "NotoSans";
const FONT_FILES = { normal: notoSansRegularUrl, bold: notoSansBoldUrl };

function fetchBase64(url) {
  return fetch(url)
    .then((response) => response.blob())
    .then(
      (blob) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]); // strip the "data:...;base64," prefix
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        })
    );
}

function addFonts(pdf) {
  return Promise.all(
    map(FONT_FILES, (url, style) =>
      fetchBase64(url).then((base64) => {
        const fileName = `${FONT}-${style}.ttf`;
        pdf.addFileToVFS(fileName, base64);
        pdf.addFont(fileName, FONT, style);
      })
    )
  );
}

function toText(value) {
  if (isNil(value)) return "";
  if (isObject(value)) return JSON.stringify(value);
  return String(value);
}

function parameterValueText(parameter) {
  const value = parameter.getExecutionValue();
  if (isArray(value)) return value.join(", ");
  if (isObject(value) && "start" in value) return `${value.start} - ${value.end}`;
  return toText(value);
}

function widgetTitle(widget) {
  const { visualization } = widget;
  const config = registeredVisualizations[visualization.type];
  const queryName = visualization.query.name;
  return config && visualization.name !== config.name ? `${visualization.name} - ${queryName}` : queryName;
}

const CELL_ALIGN = { left: "left", start: "left", center: "center", right: "right", end: "right" };

// The table page currently shown in the widget, as text: same rows (page, sorting, search, column filters),
// columns (visibility, order, titles) and cell formatting as on screen, with the pre-processor already applied
function getRenderedTableContent(table) {
  const isDataCell = (cell) => !cell.classList.contains("table-visualization-spacer");
  const headerCells = filter(table.querySelectorAll("thead > tr:last-child > th"), isDataCell);
  const rows = table.querySelectorAll(".ant-table-tbody > tr.ant-table-row");
  const firstRowCells = rows.length > 0 ? filter(rows[0].children, isDataCell) : [];
  return {
    head: [map(headerCells, (cell) => trim(cell.innerText))],
    body: map(rows, (row) => map(filter(row.children, isDataCell), (cell) => trim(cell.innerText))),
    columnStyles: Object.assign(
      {},
      ...map(firstRowCells, (cell, index) => ({
        [index]: { halign: CELL_ALIGN[window.getComputedStyle(cell).textAlign] || "left" },
      }))
    ),
  };
}

// Plotly re-renders the chart at print size; legends that sit below narrow charts go to the side
function plotlyChartImage(plot, visualization) {
  const aspect = plot.offsetHeight / plot.offsetWidth || 0.5;
  const height = Math.round(Math.min(Math.max(CHART_WIDTH * aspect, 300), 800));
  const layout = { ...plot.layout, width: CHART_WIDTH, height };
  if (plot.layout.legend && get(visualization, "options.legend.placement", "auto") === "auto") {
    layout.legend = { ...plot.layout.legend, orientation: "v", x: 1, y: 1, xanchor: "left", yanchor: "top" };
  }
  return Plotly.toImage(
    { data: plot.data, layout, config: plot.config },
    { format: "png", width: CHART_WIDTH, height, scale: CHART_SCALE }
  ).then((dataUrl) => ({ dataUrl, width: CHART_WIDTH, height }));
}

// Other SVG-based visualizations (sunburst, sankey, word cloud, ...). Uses the SVG's own size rather than the
// on-screen one: the word cloud is shrunk to its widget with a CSS transform, which would crop the image
function svgImage(svg) {
  const rect = svg.getBoundingClientRect();
  const width = svg.width.baseVal.value || rect.width;
  const height = svg.height.baseVal.value || rect.height;
  const clone = svg.cloneNode(true);
  clone.style.transform = "";
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", width);
  clone.setAttribute("height", height);
  const source = new XMLSerializer().serializeToString(clone);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width * CHART_SCALE;
      canvas.height = height * CHART_SCALE;
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve({ dataUrl: canvas.toDataURL("image/png"), width, height });
    };
    image.onerror = reject;
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
  });
}

// Image size on the page (mm): full content width, shrunk to fit on one page
function imageSize(width, height) {
  const h = (height / width) * CONTENT_WIDTH;
  const maxHeight = PAGE_HEIGHT - 2 * MARGIN;
  return h > maxHeight ? { w: (CONTENT_WIDTH * maxHeight) / h, h: maxHeight } : { w: CONTENT_WIDTH, h };
}

class PdfWriter {
  constructor(pdf, autoTable) {
    this.pdf = pdf;
    this.autoTable = autoTable;
    this.y = MARGIN;
  }

  ensureSpace(height) {
    if (this.y + height > PAGE_HEIGHT - MARGIN && this.y > MARGIN) {
      this.pdf.addPage();
      this.y = MARGIN;
    }
  }

  text(content, { size = 9, style = "normal", color = TEXT_COLOR, after = 1 } = {}) {
    const lines = this.pdf.setFont(FONT, style).setFontSize(size).splitTextToSize(content, CONTENT_WIDTH);
    const lineHeight = size * 0.42;
    lines.forEach((line) => {
      this.ensureSpace(lineHeight);
      this.pdf.setTextColor(...color).text(line, MARGIN, this.y + lineHeight * 0.8);
      this.y += lineHeight;
    });
    this.y += after;
  }

  image({ dataUrl, width, height }) {
    const { w, h } = imageSize(width, height);
    this.ensureSpace(h);
    this.pdf.addImage(dataUrl, "PNG", MARGIN, this.y, w, h, undefined, "FAST");
    this.y += h;
  }

  // Narrowest the table can get with every cell wrapped at word boundaries (mm)
  minTableWidth(rows) {
    this.pdf.setFont(FONT, "bold").setFontSize(TABLE_FONT_SIZE);
    const columnWidths = [];
    rows.forEach((row) =>
      row.forEach((cell, index) => {
        const longestWord = max(map(cell.split(/\s+/), (word) => this.pdf.getTextWidth(word))) || 0;
        columnWidths[index] = Math.max(columnWidths[index] || 0, longestWord + 2 * TABLE_CELL_PADDING);
      })
    );
    return sum(columnWidths);
  }

  table(options) {
    this.ensureSpace(20); // keep at least the header and a couple of rows with the widget title
    // Tables wrap their text to fit the page; only those too wide even then continue on the next page
    const tooWide = !options.body || this.minTableWidth([...options.head, ...options.body]) > CONTENT_WIDTH;
    this.autoTable(this.pdf, {
      startY: this.y,
      margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
      theme: "grid",
      styles: {
        font: FONT,
        fontSize: TABLE_FONT_SIZE,
        cellPadding: TABLE_CELL_PADDING,
        overflow: "linebreak",
        textColor: TEXT_COLOR,
      },
      headStyles: { fillColor: [240, 242, 245], textColor: TEXT_COLOR, fontStyle: "bold" },
      horizontalPageBreak: tooWide,
      horizontalPageBreakRepeat: 0,
      ...options,
    });
    this.y = this.pdf.lastAutoTable.finalY;
  }

  // Title and description, moved to the next page together with the content when it doesn't fit
  widgetHeader(widget, element, contentHeight) {
    const description = trim(get(element && element.querySelector(".query--description"), "innerText", ""));
    this.ensureSpace(Math.min(contentHeight + (description ? 12 : 8), PAGE_HEIGHT - 2 * MARGIN));
    this.text(widgetTitle(widget), { size: 11, style: "bold", after: 0.5 });
    if (description) this.text(description, { size: 8, color: MUTED_COLOR, after: 1 });
    this.y += 1;
  }

  async visualization(widget, element) {
    const block = await this.visualizationBlock(widget, element);
    this.widgetHeader(widget, element, block.height);
    block.write();
  }

  // What to write for the widget and roughly how much space it needs to start (mm)
  async visualizationBlock(widget, element) {
    const message = (content, color = MUTED_COLOR) => ({ height: 5, write: () => this.text(content, { color }) });
    const queryResult = widget.getQueryResult();
    const status = queryResult && queryResult.getStatus();
    if (status === "failed") return message(`Error running query: ${queryResult.getError()}`, [200, 50, 50]);
    if (status !== "done") return message("This widget has not finished loading.");

    const { visualization } = widget;
    const renderer = element && element.querySelector(".visualization-renderer");
    if (!renderer) return message("No data");
    const tableBlock = (options) => ({ height: 20, write: () => this.table(options) }); // header and a few rows
    const imageBlock = (image) => ({ height: imageSize(image.width, image.height).h, write: () => this.image(image) });

    if (visualization.type === "TABLE") {
      const table = renderer.querySelector(".table-visualization-container");
      return table ? tableBlock(getRenderedTableContent(table)) : message("No data");
    }
    const plot = renderer.querySelector(".js-plotly-plot");
    const htmlTable = renderer.querySelector("table.pvtTable") || renderer.querySelector("table");
    const svg = renderer.querySelector("svg");
    if (renderer.querySelector(".leaflet-container")) return message("Map visualizations are not included in the PDF.");
    if (plot) return imageBlock(await plotlyChartImage(plot, visualization));
    if (htmlTable) return tableBlock({ html: htmlTable });
    if (svg) return imageBlock(await svgImage(svg));
    // counter and other text visualizations
    return { height: 8, write: () => this.text(trim(renderer.innerText), { size: 12, style: "bold" }) };
  }
}

function getFileName(dashboard) {
  const name = (dashboard.name || "dashboard").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "_");
  return `${name}_${moment().format("YYYY_MM_DD")}.pdf`;
}

// Builds an A4 portrait PDF of the dashboard as shown: tables as text (the page currently shown in each table
// widget, split across PDF pages with repeated headers), charts as images, widgets stacked in grid order.
export default async function exportDashboardPdf(dashboard, { filters = [], parameters = [] } = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" }); // eslint-disable-line new-cap
  await addFonts(pdf);
  const writer = new PdfWriter(pdf, autoTable);

  writer.text(dashboard.name, { size: 16, style: "bold", after: 1 });
  writer.text(`Generated ${moment().format("DD MMM YYYY, HH:mm")}`, { size: 8, color: MUTED_COLOR, after: 3 });
  parameters.forEach((parameter) => {
    writer.text(`${parameter.title || parameter.name}: ${parameterValueText(parameter)}`, { size: 8 });
  });
  filters
    .filter((f) => !isNil(f.current) && !(isArray(f.current) && f.current.length === 0))
    .forEach((f) => writer.text(`${f.friendlyName || f.name}: ${toText(f.current)}`, { size: 8 }));
  writer.y += GAP - 2;

  for (const widget of sortBy(dashboard.widgets, ["options.position.row", "options.position.col"])) {
    const element = document.querySelector(`[data-widgetid="${widget.id}"]`);
    if (widget.type === WidgetTypeEnum.TEXTBOX) {
      const text = element ? trim(element.innerText) : trim(widget.text);
      if (text) writer.text(text);
    } else if (widget.type === WidgetTypeEnum.VISUALIZATION) {
      await writer.visualization(widget, element); // eslint-disable-line no-await-in-loop
    }
    writer.y += GAP;
  }

  pdf.save(getFileName(dashboard));
}
