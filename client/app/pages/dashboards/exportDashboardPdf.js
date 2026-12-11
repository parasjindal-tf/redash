import { get, last, sortBy } from "lodash";
import moment from "moment";
import ImagePdf from "@/lib/imagePdf";
import { triggerDownload } from "@/lib/downloadData";

// A4 portrait, in mm
const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 10;
const GAP = 4;
const CONTENT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const MAX_IMAGE_HEIGHT = PAGE_HEIGHT - 2 * MARGIN;

const PIXEL_RATIO = 2;
// Long tables are captured in segments of this height (px) to stay well within browser canvas size limits
const SEGMENT_HEIGHT = 6000;
const JPEG_QUALITY = 0.92;

// Controls that should not appear in the PDF
const EXCLUDED_CLASSES = ["widget-actions", "hidden-print", "modebar-container", "refresh-indicator"];
const TRANSPARENT_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

function isIncluded(node) {
  return !(node.classList && EXCLUDED_CLASSES.some((name) => node.classList.contains(name)));
}

function widgetElement(widget) {
  return document.querySelector(`[data-widgetid="${widget.id}"]`);
}

function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject) : reject()),
      "image/jpeg",
      JPEG_QUALITY
    );
  });
}

// Stacks captured elements down A4 pages. Everything uses the same scale (dashboard width = page content width),
// so text keeps the same size; only elements wider than the page (wide tables) are scaled down to fit.
class PdfWriter {
  constructor(capture, dashboardWidth) {
    this.pdf = new ImagePdf(PAGE_WIDTH, PAGE_HEIGHT);
    this.capture = capture;
    this.mmPerPx = CONTENT_WIDTH / dashboardWidth;
    this.y = MARGIN;
  }

  scaleFor(pxWidth) {
    return Math.min(this.mmPerPx, CONTENT_WIDTH / pxWidth);
  }

  remaining() {
    return PAGE_HEIGHT - MARGIN - this.y;
  }

  isPageEmpty() {
    return this.y === MARGIN;
  }

  newPage() {
    this.pdf.addPage();
    this.y = MARGIN;
  }

  ensureSpace(height) {
    if (height > this.remaining() && !this.isPageEmpty()) {
      this.newPage();
    }
  }

  async drawCanvas(canvas, width, height) {
    const jpeg = await canvasToJpeg(canvas);
    this.pdf.addJpeg(jpeg, canvas.width, canvas.height, MARGIN, this.y, width, height);
    this.y += height;
  }

  // Anything taller than a page is scaled down to fit one
  async addElement(element) {
    if (!element) return;
    const canvas = await this.capture(element);
    const pxWidth = canvas.width / PIXEL_RATIO;
    let width = pxWidth * this.scaleFor(pxWidth);
    let height = (canvas.height / canvas.width) * width;
    if (height > MAX_IMAGE_HEIGHT) {
      width *= MAX_IMAGE_HEIGHT / height;
      height = MAX_IMAGE_HEIGHT;
    }
    this.ensureSpace(height);
    await this.drawCanvas(canvas, width, height);
    this.y += GAP;
  }

  // Table widget: widget header, then every table row, split across pages at row boundaries
  // (column headers repeated on each page). The untouched table is captured in tall segments and each page's rows
  // are cut out of those images, so row heights and column widths stay exactly as rendered.
  async addTable(element) {
    const table = element.querySelector(".table-visualization-container");
    const rows = table ? Array.from(table.querySelectorAll(".ant-table-tbody > tr.ant-table-row")) : [];
    if (rows.length === 0) {
      await this.addElement(element.querySelector(".tile"));
      return;
    }

    const tableTop = table.getBoundingClientRect().top;
    const rowTops = rows.map((row) => row.getBoundingClientRect().top - tableTop);
    const rowBottoms = rows.map((row) => row.getBoundingClientRect().bottom - tableTop);
    const columnsHeight = rowTops[0];
    const tableWidth = Math.ceil(Math.max(table.scrollWidth, table.offsetWidth)); // wide tables overflow
    const tableHeight = Math.ceil(last(rowBottoms));
    const mmPerPx = this.scaleFor(tableWidth);

    let segment = null;
    // Image of the table between `top` and `bottom` (px from the table top)
    const cut = async (top, bottom) => {
      if (!segment || top < segment.top || bottom > segment.top + segment.height) {
        const height = Math.ceil(Math.min(Math.max(SEGMENT_HEIGHT, bottom - top), tableHeight - top));
        const canvas = await this.capture(table, {
          width: tableWidth,
          height,
          style: { transform: `translateY(${-top}px)` },
        });
        segment = { top, height, canvas };
      }
      const slice = document.createElement("canvas");
      slice.width = segment.canvas.width;
      slice.height = Math.ceil((bottom - top) * PIXEL_RATIO);
      slice.getContext("2d").drawImage(segment.canvas, 0, -Math.round((top - segment.top) * PIXEL_RATIO));
      return slice;
    };

    const header = await this.capture(element.querySelector(".widget-header"));
    const headerWidth = (header.width / PIXEL_RATIO) * this.mmPerPx;
    const headerHeight = (header.height / header.width) * headerWidth;
    // keep the widget header together with the column headers and the first rows
    const firstRowsHeight = (rowBottoms[Math.min(2, rows.length - 1)] - rowTops[0] + columnsHeight) * mmPerPx;
    this.ensureSpace(headerHeight + firstRowsHeight);
    await this.drawCanvas(header, headerWidth, headerHeight);

    const columns = await cut(0, columnsHeight);
    let start = 0;
    while (start < rows.length) {
      const available = this.remaining() / mmPerPx - columnsHeight;
      let end = start;
      while (end + 1 < rows.length && rowBottoms[end + 1] - rowTops[start] <= available) {
        end += 1;
      }
      if (rowBottoms[end] - rowTops[start] > available && !this.isPageEmpty()) {
        this.newPage();
      } else {
        const rowsImage = await cut(rowTops[start], rowBottoms[end]); // eslint-disable-line no-await-in-loop
        const pageImage = document.createElement("canvas");
        pageImage.width = rowsImage.width;
        pageImage.height = columns.height + rowsImage.height;
        const context = pageImage.getContext("2d");
        context.drawImage(columns, 0, 0);
        context.drawImage(rowsImage, 0, columns.height);
        // eslint-disable-next-line no-await-in-loop
        await this.drawCanvas(pageImage, tableWidth * mmPerPx, (pageImage.height / PIXEL_RATIO) * mmPerPx);
        start = end + 1;
        if (start < rows.length) {
          this.newPage();
        }
      }
    }
    this.y += GAP;
  }
}

function getFileName(dashboard) {
  const name = (dashboard.name || "dashboard").replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "_");
  return `${name}_${moment().format("YYYY_MM_DD")}.pdf`;
}

// Expects the dashboard in export mode (single-column grid, tables with all rows; see usePdfExport).
// Widgets are stacked full width in grid order.
export default async function exportDashboardPdf(dashboard) {
  const htmlToImage = await import("html-to-image");

  const page = document.querySelector(".dashboard-page");
  const fontEmbedCSS = await htmlToImage.getFontEmbedCSS(page);
  const capture = (element, options = {}) =>
    htmlToImage.toCanvas(element, {
      pixelRatio: PIXEL_RATIO,
      backgroundColor: "#ffffff",
      fontEmbedCSS,
      imagePlaceholder: TRANSPARENT_PIXEL,
      filter: isIncluded,
      ...options,
    });

  const writer = new PdfWriter(capture, page.querySelector(".react-grid-layout").offsetWidth);
  await writer.addElement(page.querySelector(".dashboard-header .page-title h3"));
  await writer.addElement(page.querySelector('[data-test="DashboardParameters"]'));
  await writer.addElement(page.querySelector('[data-test="DashboardFilters"]'));

  for (const widget of sortBy(dashboard.widgets, ["options.position.row", "options.position.col"])) {
    const element = widgetElement(widget);
    if (element) {
      if (get(widget, "visualization.type") === "TABLE") {
        await writer.addTable(element); // eslint-disable-line no-await-in-loop
      } else {
        await writer.addElement(element.querySelector(".tile")); // eslint-disable-line no-await-in-loop
      }
    }
  }

  triggerDownload(writer.pdf.toBlob(), getFileName(dashboard), "application/pdf");
}
